import { LIMITS, clientKey, json, rateLimit, readJson, redis } from './_lib/push.js'

/**
 * The landing page's neighborhood waitlist. Keeps the neighborhood and an email or phone number in one Redis list,
 * nothing else (no IP, no user agent; the rate limit keeps only a hash of the IP, for an hour). Read it with LRANGE waitlist 0 -1.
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
  const hood = typeof b.hood === 'string' ? b.hood.trim().slice(0, 60) : ''
  const contact = typeof b.contact === 'string' ? b.contact.trim().slice(0, 120) : ''
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)
  const phone = /^\+?[\d\s().-]{10,20}$/.test(contact)
  if (!hood || (!email && !phone)) return json({ error: 'Add a neighborhood and an email or phone number.' }, 400)
  await redis().rpush('waitlist', JSON.stringify({ hood, contact, at: new Date().toISOString() }))
  return json({ ok: true })
}
