import { timingSafeEqual } from 'node:crypto'
import { notion, notionHeaders, uploadImage } from './_lib/notion.js'
import { json, readJson } from './_lib/push.js'

/**
 * Matt's in-app Note tool (src/ui/NoteTool.tsx): a line of text, a picture of the screen and where it was taken,
 * appended to the "Matt's UX notes" page in Notion as an unchecked to-do. Agents turn those into Backlog tasks
 * (.claude/skills/ux-notes). Locked by NOTES_KEY, which only Matt's phone knows.
 *
 * Env: NOTES_KEY, NOTION_TOKEN (its integration must be connected to the page), NOTES_PAGE (defaults to the page id).
 */
const PAGE = '43c6a7ec-cf21-81b9-b4f5-fd530602bd9a'
const MAX_BODY = 4_000_000
const headers = notionHeaders

function keyOk(given) {
  const want = process.env.NOTES_KEY
  if (!want || typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b)
}

const text = (content, extra = {}) => ({ type: 'text', text: { content: content.slice(0, 2000) }, ...extra })

/** @param {Request} req */
export async function POST(req) {
  if (!process.env.NOTES_KEY || !process.env.NOTION_TOKEN) return json({ error: 'not configured' }, 503)
  const b = await readJson(req, MAX_BODY)
  if (!b) return json({ error: 'bad request' }, 400)
  if (!keyOk(b.key)) return json({ error: 'wrong key' }, 401)
  // Unlocking the tool on a phone checks the key, and that Notion lets the integration see the page.
  if (b.check === true) {
    try {
      await notion(`/blocks/${process.env.NOTES_PAGE || PAGE}`, { headers: headers() })
    } catch (e) {
      console.error('notes page check failed:', e.message)
      return json({ error: 'notion page' }, 424)
    }
    return json({ ok: true })
  }
  const note = typeof b.text === 'string' ? b.text.trim().slice(0, 4000) : ''
  const context = Array.isArray(b.context) ? b.context.filter((l) => typeof l === 'string').slice(0, 30) : []
  const images = Array.isArray(b.images) ? b.images.filter((s) => typeof s === 'string').slice(0, 3) : []
  if (!note && !images.length) return json({ error: 'empty note' }, 400)

  const children = []
  let imageFailed = false
  for (const img of images) {
    try {
      const id = await uploadImage(img)
      if (id) children.push({ type: 'image', image: { type: 'file_upload', file_upload: { id } } })
    } catch (e) {
      imageFailed = true
      console.error('note image upload failed:', e.message)
    }
  }
  if (context.length)
    children.push({
      type: 'paragraph',
      paragraph: { rich_text: [text(context.join('\n'), { annotations: { color: 'gray' } })] },
    })

  try {
    await notion(`/blocks/${process.env.NOTES_PAGE || PAGE}/children`, {
      method: 'PATCH',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        children: [{ type: 'to_do', to_do: { rich_text: [text(note || '(screenshot)')], checked: false, children } }],
      }),
    })
  } catch (e) {
    console.error('note append failed:', e.message)
    return json({ error: 'notion failed' }, 502)
  }
  return json({ ok: true, imageFailed })
}
