import { notion, notionHeaders, uploadImage } from './_lib/notion.js'
import { LIMITS, clientKey, json, rateLimit, readJson, redis } from './_lib/push.js'

/**
 * Send feedback, from the You tab in the app (src/ui/FeedbackSheet.tsx): what the person wrote, an optional screenshot
 * they picked, and the screen, app build and phone type (never coordinates; the parked block's name at most).
 * Kept in the Redis list `feedback` (LRANGE feedback 0 -1; the screenshot isn't kept there) and added as a row to the
 * Feedback database in Notion, Channel In-app and Status New, with the screenshot attached.
 *
 * Env: Upstash Redis (required, like api/report.js), NOTION_TOKEN (its integration must be connected to the Feedback
 * database; without it the row is skipped), NOTION_FEEDBACK_DB (defaults to the Dodger Feedback database).
 */
const DB = '43c6a7ec-cf21-81a3-8188-cbc716ca1709'
const MAX_BODY = 3_000_000

const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const rich = (s) => ({ rich_text: s ? [{ text: { content: s.slice(0, 2000) } }] : [] })

/** First line of the message, cut at a word, as the row's title. */
export function summary(message) {
  const line = message.split('\n')[0].trim()
  if (line.length <= 80) return line
  const cut = line.slice(0, 80)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : 80)}…`
}

/** @param {{ message: string, screen: string, build: string, device: string, block: string, at: string }} f @param {string | null} image */
async function addRow(f, image) {
  let upload = null
  if (image) {
    try {
      upload = await uploadImage(image, 'feedback')
    } catch (e) {
      console.error('feedback screenshot upload failed:', e.message)
    }
  }
  const properties = {
    Summary: { title: [{ text: { content: summary(f.message) } }] },
    Details: rich(f.message),
    Channel: { select: { name: 'In-app' } },
    Status: { status: { name: 'New' } },
    Screen: rich(f.screen),
    Build: rich(f.build),
    Device: rich(f.device),
    'Block or location': rich(f.block),
  }
  if (upload)
    properties.Screenshot = { files: [{ type: 'file_upload', file_upload: { id: upload }, name: 'Screenshot' }] }
  await notion('/pages', {
    method: 'POST',
    headers: notionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ parent: { database_id: process.env.NOTION_FEEDBACK_DB || DB }, properties }),
  })
}

/** @param {Request} req */
export async function POST(req) {
  if (!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)) return json({ error: 'not configured' }, 503)
  const limited =
    (await rateLimit('fb', clientKey(req), LIMITS.waitlistIpHour, 3600)) ??
    (await rateLimit('fb', 'all', LIMITS.waitlistPerDay, 86_400))
  if (limited) return limited
  const b = await readJson(req, MAX_BODY)
  if (!b) return json({ error: 'bad request' }, 400)
  const f = {
    message: str(b.message, 2000),
    screen: str(b.screen, 200),
    build: str(b.build, 80),
    device: str(b.device, 200),
    block: str(b.block, 120),
    at: new Date().toISOString(),
  }
  if (!f.message) return json({ error: 'bad request' }, 400)
  const image = typeof b.image === 'string' && /^data:image\/(jpeg|png);base64,/.test(b.image) ? b.image : null
  await redis().rpush('feedback', JSON.stringify({ ...f, screenshot: !!image }))
  if (process.env.NOTION_TOKEN) {
    try {
      await addRow(f, image)
    } catch (e) {
      console.error('feedback row failed:', e.message)
    }
  }
  return json({ ok: true })
}
