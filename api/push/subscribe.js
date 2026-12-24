import { linkIfSignedIn } from '../_lib/account.js'
import { LIMITS, getDevice, ipLimit, json, notConfigured, putDevice, rateLimit, readJson, validId, validSub } from '../_lib/push.js'
/** Save or refresh this device's push subscription. The app calls it on permission and on every launch. */
export async function POST(req) {
  const off = notConfigured() ?? (await ipLimit(req))
  if (off) return off
  const b = await readJson(req)
  if (!b || !validId(b.deviceId) || !validSub(b.subscription)) return json({ error: 'bad request' }, 400)
  const now = new Date().toISOString()
  const prev = await getDevice(b.deviceId)
  if (!prev) {
    const full = await rateLimit('newdev', 'all', LIMITS.newDevicesPerDay, 86_400)
    if (full) return full
  }
  const userId = await linkIfSignedIn(req, b.deviceId, prev)
  await putDevice(b.deviceId, {
    ...prev,
    userId,
    sub: b.subscription,
    platform: String(b.platform ?? 'unknown').slice(0, 16),
    standalone: !!b.standalone,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  })
  return json({ ok: true, spot: prev?.spot ? { version: prev.spot.version } : null })
}
/** Forget this device (notifications turned off). */
export async function DELETE(req) {
  const off = notConfigured() ?? (await ipLimit(req))
  if (off) return off
  const b = await readJson(req)
  if (!b || !validId(b.deviceId)) return json({ error: 'bad request' }, 400)
  const { deleteDevice } = await import('../_lib/push.js')
  await deleteDevice(b.deviceId)
  return json({ ok: true })
}
/** The public VAPID key, so the app can subscribe without baking it into the build. */
export function GET() {
  const key = process.env.VAPID_PUBLIC_KEY?.trim()
  return key ? json({ key }) : json({ error: 'push not configured' }, 503)
}
