import { getDevice, ipLimit, json, notConfigured, readJson, snooze, validId } from '../_lib/push.js'
/** "Snooze 10 min" from an Android notification: send the same reminder again in ten minutes. */
export async function POST(req) {
  const off = notConfigured() ?? (await ipLimit(req))
  if (off) return off
  const b = await readJson(req)
  if (!b || !validId(b.deviceId) || typeof b.version !== 'string' || typeof b.kind !== 'string')
    return json({ error: 'bad request' }, 400)
  const d = await getDevice(b.deviceId)
  if (d?.spot?.version !== b.version || !d.spot.reminders.some((r) => r.kind === b.kind))
    return json({ result: 'stale' })
  return json({ result: (await snooze(b.deviceId, b.version, b.kind)) ? 'snoozed' : 'limit' })
}
