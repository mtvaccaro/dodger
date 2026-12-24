import { notifyQuestion } from './_lib/notify.js'
import { LIMITS, clientKey, json, rateLimit, readJson, redis } from './_lib/push.js'

/**
 * The landing page's Ask your own question form, under the FAQ: a question and an email for the answer. Keeps them in one
 * Redis list (no IP, no user agent; the rate limit keeps only a hash of the IP, for an hour). Read it with LRANGE waitlist 0 -1.
 * Each question is also emailed to hello@dodger.nyc and added to the Notion Site questions database (`_lib/notify.js`).
 */
/** @param {Request} req */
export async function POST(req) {
  if (!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)) return json({ error: 'not configured' }, 503)
  const limited =
    (await rateLimit('wl', clientKey(req), LIMITS.waitlistIpHour, 3600)) ??
    (await rateLimit('wl', 'all', LIMITS.waitlistPerDay, 86_400))
  if (limited) return limited
  const b = await readJson(req, 2000)
  if (!b) return json({ error: 'bad request' }, 400)
  // Bots fill the hidden field.
  if (b.website) return json({ ok: true })
  const email = typeof b.email === 'string' ? b.email.trim().slice(0, 120) : ''
  const message = typeof b.message === 'string' ? b.message.trim().slice(0, 500) : ''
  if (!message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Add your question and your email.' }, 400)
  const q = { email, message, at: new Date().toISOString() }
  await redis().rpush('waitlist', JSON.stringify(q))
  await notifyQuestion(q)
  return json({ ok: true })
}
