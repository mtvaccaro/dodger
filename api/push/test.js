import { LIMITS, clientKey, getDevice, json, notConfigured, push, rateLimit, readJson, redis, validId } from '../_lib/push.js'
/** Send a push right now, to prove the whole pipeline works the moment permission is granted. */
export async function POST(req) {
  const off = notConfigured() ?? (await rateLimit('test', clientKey(req), LIMITS.testsPerIpHour, 3600))
  if (off) return off
  const b = await readJson(req)
  if (!b || !validId(b.deviceId)) return json({ error: 'bad request' }, 400)
  const body = typeof b.body === 'string' ? b.body.slice(0, 160) : "You're set. We'll remind you before the sweeper."
  // One test a minute per device.
  if ((await redis().set(`test:${b.deviceId}`, 1, { nx: true, ex: 60 })) !== 'OK') return json({ result: 'throttled' })
  const d = await getDevice(b.deviceId)
  if (!d) return json({ error: 'not subscribed' }, 404)
  const result = await push(b.deviceId, d, { title: 'Reminders are on', body, url: '/app/', kind: 'test', tag: 'test' })
  return json({ result }, result === 'sent' ? 200 : 502)
}
