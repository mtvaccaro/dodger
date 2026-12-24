import { linkIfSignedIn } from '../_lib/account.js'
import { createHash } from 'node:crypto'
import {
  cleanKinds,
  LIMITS,
  getDevice,
  ipLimit,
  json,
  notConfigured,
  putDevice,
  rateLimit,
  readJson,
  schedule,
  spotBorough,
  unschedule,
  validId,
  wants,
} from '../_lib/push.js'
const KINDS = new Set(['nightBefore', 'soon', 'now', 'skip', 'trip', 'best'])
/** "No sweeping tomorrow" pushes per spot: one per called-off sweep before the deadline. */
const MAX_SKIPS = 3
const DAY = 86_400_000
const str = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)
function cleanReminders(v) {
  if (!Array.isArray(v) || v.length > 5 + MAX_SKIPS) return null
  const out = []
  for (const r of v) {
    const at = str(r.at, 40)
    const title = str(r.title, 90)
    const body = str(r.body, 240)
    const path = str(r.path, 120)
    if (!at || !title || !body || !path || !KINDS.has(r.kind) || !path.startsWith('/app/')) return null
    const t = Date.parse(at)
    if (!Number.isFinite(t) || t > Date.now() + 60 * DAY) return null
    out.push({ kind: r.kind, at: new Date(t).toISOString(), title, body, path })
  }
  // Any number of skips up to the cap, but each other kind at most once.
  const others = out.filter((r) => r.kind !== 'skip')
  if (out.length - others.length > MAX_SKIPS || new Set(others.map((r) => r.kind)).size < others.length) return null
  return out
}
/**
 * Set the parked spot, its reminders and which of them this device wants (`kinds`; all of them when left out),
 * replacing (and cancelling) whatever was scheduled before.
 */
export async function PUT(req) {
  const off = notConfigured() ?? (await ipLimit(req))
  if (off) return off
  const b = await readJson(req)
  if (!b || !validId(b.deviceId) || !b.spot) return json({ error: 'bad request' }, 400)
  const carId = str(b.spot.carId, 40)
  const faceId = str(b.spot.faceId, 80)
  const label = str(b.spot.label, 140)
  const deadline = str(b.spot.deadline, 40)
  const reminders = cleanReminders(b.spot.reminders)
  const kinds = cleanKinds(b.spot.kinds)
  // Whether the deadline is a sweep, which a live suspension can call off. Older apps don't say: never called off.
  const sweep = b.spot.sweep === true
  // Which borough's suspensions apply. Older apps don't say: Brooklyn.
  const borough = spotBorough(b.spot.borough)
  if (
    !carId ||
    !faceId ||
    !label ||
    !deadline ||
    !Number.isFinite(Date.parse(deadline)) ||
    !reminders ||
    !kinds ||
    borough === null
  )
    return json({ error: 'bad request' }, 400)
  const found = await getDevice(b.deviceId)
  if (!found) return json({ error: 'not subscribed' }, 404)
  const userId = await linkIfSignedIn(req, b.deviceId, found)
  const d = { ...found, userId }
  const version = createHash('sha256')
    // The borough joins the hash only when sent, so spots saved before it existed keep their version.
    .update(JSON.stringify([carId, faceId, deadline, reminders, kinds, sweep, ...(borough ? [borough] : [])]))
    .digest('base64url')
    .slice(0, 16)
  if (d.spot?.version === version) {
    if (found.userId !== userId) await putDevice(b.deviceId, d)
    return json({ ok: true, version, unchanged: true })
  }
  // Only real changes count, since each one queues QStash messages.
  const limited =
    (await rateLimit('spot', b.deviceId, LIMITS.spotsPerDevice, 86_400)) ??
    (await rateLimit('spots', 'all', LIMITS.spotsPerDay, 86_400))
  if (limited) return limited
  if (d.spot) await unschedule(d.spot)
  const spot = await schedule(b.deviceId, {
    version,
    carId,
    faceId,
    label,
    deadline: new Date(Date.parse(deadline)).toISOString(),
    reminders,
    kinds,
    sweep,
    ...(borough ? { borough } : {}),
    queued: [],
    waiting: [],
  })
  await putDevice(b.deviceId, { ...d, spot })
  return json({ ok: true, version, scheduled: reminders.filter((r) => wants(spot, r.kind)).map((r) => r.at) })
}
/**
 * The car moved (or reminders were turned off): cancel everything for the spot. Sign-out sends `unlink` with the
 * ending session, which also takes the device off the account.
 */
export async function DELETE(req) {
  const off = notConfigured() ?? (await ipLimit(req))
  if (off) return off
  const b = await readJson(req)
  if (!b || !validId(b.deviceId)) return json({ error: 'bad request' }, 400)
  const d = await getDevice(b.deviceId)
  if (!d) return json({ ok: true })
  const userId = await linkIfSignedIn(req, b.deviceId, d, { unlink: b.unlink === true })
  if (d.spot) await unschedule(d.spot)
  if (d.spot || d.userId !== userId) {
    delete d.spot
    await putDevice(b.deviceId, { ...d, userId })
  }
  return json({ ok: true })
}
