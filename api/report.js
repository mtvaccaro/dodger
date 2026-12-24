import { notifyReport } from './_lib/notify.js'
import { LIMITS, clientKey, json, rateLimit, readJson, redis } from './_lib/push.js'

const REASONS = ['The sign says something else', 'Wrong sweep time', 'Wrong block or side', 'Something else']

/**
 * "This looks wrong" in the app: the block (its name and id, never coordinates), what's wrong and an optional note.
 * Kept in the Redis list `reports` (read it with LRANGE reports 0 -1) and sent to Notion and email (`_lib/notify.js`).
 */
/** @param {Request} req */
export async function POST(req) {
  if (!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)) return json({ error: 'not configured' }, 503)
  const limited =
    (await rateLimit('rp', clientKey(req), LIMITS.waitlistIpHour, 3600)) ??
    (await rateLimit('rp', 'all', LIMITS.waitlistPerDay, 86_400))
  if (limited) return limited
  const b = await readJson(req, 2000)
  if (!b) return json({ error: 'bad request' }, 400)
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  const r = {
    place: str(b.place, 120),
    faceId: str(b.faceId, 80),
    reason: REASONS.includes(b.reason) ? b.reason : '',
    note: str(b.note, 500),
    at: new Date().toISOString(),
  }
  if (!r.place || !r.reason) return json({ error: 'bad request' }, 400)
  await redis().rpush('reports', JSON.stringify(r))
  await notifyReport(r)
  return json({ ok: true })
}
