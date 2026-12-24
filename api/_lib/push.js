/**
 * Server side of Dodger's reminders. One JSON record per device in Upstash Redis; each reminder is a QStash
 * message delayed to its exact minute. QStash's free plan delays at most 7 days, so reminders further out wait in
 * a sorted set until the daily cron (api/cron/promote.ts) hands them to QStash.
 *
 * A device is a random id plus its push subscription. No coordinates are stored, only the block's id and label. A
 * signed-in user's devices are also listed under the user (linkDevice, from linkIfSignedIn in account.js on every
 * subscribe and spot call), so moving the car on one phone cancels the others' reminders for it (clearUserSpots) and
 * deleting the account removes them all.
 */
import { Client, Receiver } from '@upstash/qstash'
import { Redis } from '@upstash/redis'
import * as webpush from 'web-push'
import { createHash } from 'node:crypto'
import { cleanBorough } from './boroughs.js'
/**
 * @typedef {'nightBefore' | 'soon' | 'now' | 'skip' | 'trip' | 'best' | 'test' | 'cleanup'} Kind
 * @typedef {{ kind: Kind, at: string, title: string, body: string, path: string }} Reminder
 *   `at` is ISO; `path` is where in the app a tap opens, e.g. /app/?route=A.
 * @typedef {{ nightBefore: boolean, soon: boolean, now: boolean }} Kinds
 *   Which reminders this device wants. The app sends every reminder of a spot with these choices, and the server
 *   schedules and sends only the chosen ones.
 * @typedef {{ version: string, carId: string, faceId: string, label: string, deadline: string,
 *   reminders: Reminder[], kinds?: Kinds, sweep?: boolean, calledOff?: string, borough?: string,
 *   queued: string[], waiting: string[] }} Spot
 *   `version` changes whenever the reminders or the choices do, and stale messages compare against it. `queued`
 *   holds QStash message ids (to cancel on change); `waiting` the sorted-set members still waiting for the cron.
 *   A spot without `kinds` (from an older app) wants all of its reminders. `sweep`: the deadline is a street
 *   sweep, so a live ASP suspension that day calls it off (api/_lib/asp.js); `calledOff` is the day it was.
 *   `borough` (api/_lib/boroughs.js) picks which borough's suspensions apply; a spot without one is in Brooklyn.
 * @typedef {{ sub: webpush.PushSubscription, platform: string, standalone: boolean, createdAt: string,
 *   updatedAt: string, spot?: Spot, userId?: string | null }} Device
 *   `userId`: the account the device was signed in to at its last push call (null: signed out; absent: from before
 *   it was kept).
 *   `skip` reminders ("no sweeping tomorrow", the evening before a called-off sweep) can come more than once and
 *   no choice turns them off: they go whenever push is on for the spot. Nor does `trip` (trip mode:
 *   the spot runs out while you're away, or when it runs out once you're back).
 * @typedef {{ id: string, version: string, kind: Kind | `skip-${number}`, snooze?: number }} Job
 *   A job's kind is its reminder's, except skips, which are numbered in the order of the spot's reminders.
 */
const DAY = 86_400_000
/** Hand reminders to QStash this far ahead; under its 7-day limit with room for the cron's hour of slack. */
export const QUEUE_AHEAD_MS = 6.5 * DAY
/** Device records expire this long after the app last checked in. */
const DEVICE_TTL_S = 120 * 86_400
const DUE = 'due'
/** A spot's borough from a request: undefined when the app didn't say (Brooklyn), null when it's not one of five. */
export const spotBorough = (v) => (v == null ? undefined : cleanBorough(v, undefined))
const env = (k) => process.env[k]?.trim() || undefined
/** The env vars push needs that aren't set, so endpoints can answer 503 plainly instead of failing midway. */
export function missingConfig() {
  const need = [
    ['UPSTASH_REDIS_REST_URL or KV_REST_API_URL', env('UPSTASH_REDIS_REST_URL') ?? env('KV_REST_API_URL')],
    ['UPSTASH_REDIS_REST_TOKEN or KV_REST_API_TOKEN', env('UPSTASH_REDIS_REST_TOKEN') ?? env('KV_REST_API_TOKEN')],
    ['QSTASH_TOKEN', env('QSTASH_TOKEN')],
    ['QSTASH_CURRENT_SIGNING_KEY', env('QSTASH_CURRENT_SIGNING_KEY')],
    ['QSTASH_NEXT_SIGNING_KEY', env('QSTASH_NEXT_SIGNING_KEY')],
    ['VAPID_PUBLIC_KEY', env('VAPID_PUBLIC_KEY')],
    ['VAPID_PRIVATE_KEY', env('VAPID_PRIVATE_KEY')],
  ]
  return need.filter(([, v]) => !v).map(([k]) => k)
}
let _redis = null
export const redis = () =>
  (_redis ??= new Redis({
    url: env('UPSTASH_REDIS_REST_URL') ?? env('KV_REST_API_URL'),
    token: env('UPSTASH_REDIS_REST_TOKEN') ?? env('KV_REST_API_TOKEN'),
  }))
let _qstash = null
const qstash = () => (_qstash ??= new Client({ token: env('QSTASH_TOKEN'), baseUrl: env('QSTASH_URL') }))
/** Where QStash calls back. Signatures are checked against this exact URL. */
export const origin = () =>
  env('PUBLIC_ORIGIN') ??
  (env('VERCEL_PROJECT_PRODUCTION_URL') ? `https://${env('VERCEL_PROJECT_PRODUCTION_URL')}` : 'https://dodger.nyc')
export const SEND_PATH = '/api/push/send'
let vapidSet = false
function vapid() {
  if (vapidSet) return
  webpush.setVapidDetails(
    env('VAPID_SUBJECT') ?? 'mailto:hello@dodger.nyc',
    env('VAPID_PUBLIC_KEY'),
    env('VAPID_PRIVATE_KEY'),
  )
  vapidSet = true
}
// ---------- Records ----------
const key = (id) => `dev:${id}`
/** @param {string} id @returns {Promise<Device | null>} */
export async function getDevice(id) {
  return (await redis().get(key(id))) ?? null
}
/** @param {string} id @param {Device} d */
export async function putDevice(id, d) {
  await redis().set(key(id), { ...d, updatedAt: new Date().toISOString() }, { ex: DEVICE_TTL_S })
  await indexSpot(id, d.spot)
}
/** Every device id, a page at a time (SCAN, so Redis is never blocked). */
export async function* deviceKeys() {
  let cursor = '0'
  do {
    const [next, keys] = await redis().scan(cursor, { match: 'dev:*', count: 200 })
    for (const k of keys) yield String(k).slice(4)
    cursor = String(next)
  } while (cursor !== '0')
}
export async function deleteDevice(id) {
  const d = await getDevice(id)
  if (d?.spot) await unschedule(d.spot)
  await redis().del(key(id))
  await redis().zrem(SWEEPS, id)
}
// ---------- Sweep index ----------
/**
 * Devices whose spot's deadline is a sweep that a suspension could still call off, scored by the deadline, so the
 * 311 poll reads only the devices sweeping on a suspended day (api/_lib/asp.js) instead of scanning them all. One
 * member per device; putDevice and deleteDevice keep it in step with the record, so saving, moving, clearing,
 * calling off and the deadline's cleanup all update it. Devices saved before it existed are added once by
 * indexAllSpots.
 */
export const SWEEPS = 'asp:sweeps'
/** @param {string} id @param {Spot | undefined} spot */
export async function indexSpot(id, spot) {
  const due = spot ? Date.parse(spot.deadline) : NaN
  if (spot?.sweep && !spot.calledOff && Number.isFinite(due)) await redis().zadd(SWEEPS, { score: due, member: id })
  else await redis().zrem(SWEEPS, id)
}
/** Ids of devices with a sweep deadline from `from` through `to` (ms). @returns {Promise<string[]>} */
export async function sweepsBetween(from, to) {
  return ((await redis().zrange(SWEEPS, from, to, { byScore: true })) ?? []).map(String)
}
/** Drop entries whose deadline passed before `before` (a device with no newer spot). */
export async function pruneSweeps(before) {
  await redis().zremrangebyscore(SWEEPS, 0, before)
}
/** Index every device's spot: once, for records saved before the index. Returns how many devices it read. */
export async function indexAllSpots() {
  let n = 0
  for await (const id of deviceKeys()) {
    const d = await getDevice(id)
    if (d) await indexSpot(id, d.spot)
    n++
  }
  return n
}
// A signed-in user's devices, so deleting the account can find them. Filled when a device subscribes while signed in.
const userDevicesKey = (userId) => `user:${userId}:devices`
/** @param {string} userId @param {string} deviceId */
export async function linkDevice(userId, deviceId) {
  await redis().sadd(userDevicesKey(userId), deviceId)
  await redis().expire(userDevicesKey(userId), DEVICE_TTL_S)
}
/** Take a device off the user's list: signed out on it, or signed in to another account. */
export async function unlinkDevice(userId, deviceId) {
  await redis().srem(userDevicesKey(userId), deviceId)
}
/**
 * Delete every device linked to the user, plus `alsoIds` (the device making the request), cancelling their queued
 * reminders. Returns how many device records were removed.
 * @param {string} userId @param {string[]} [alsoIds]
 */
export async function deleteUserDevices(userId, alsoIds = []) {
  const linked = /** @type {string[]} */ ((await redis().smembers(userDevicesKey(userId))) ?? [])
  const ids = [...new Set([...linked, ...alsoIds.filter(validId)])]
  let n = 0
  for (const id of ids) {
    if (await getDevice(id)) n++
    await deleteDevice(id)
  }
  await redis().del(userDevicesKey(userId))
  return n
}
/**
 * Cancel the spot and its queued reminders on each of the user's devices whose spot `matches` (a car moved, or
 * replaced, on another device), except `exceptId`. The device reschedules for the current car when it next syncs.
 * Returns how many spots were cleared.
 * @param {string} userId @param {(spot: Spot) => boolean} matches @param {string} [exceptId]
 */
export async function clearUserSpots(userId, matches, exceptId) {
  const ids = /** @type {string[]} */ ((await redis().smembers(userDevicesKey(userId))) ?? [])
  let n = 0
  for (const id of ids) {
    if (id === exceptId) continue
    const d = await getDevice(id)
    // Signed out since, or signed in to another account: not this user's phone any more.
    if (d?.userId !== undefined && d.userId !== userId) {
      await unlinkDevice(userId, id)
      continue
    }
    if (!d?.spot || !matches(d.spot)) continue
    await unschedule(d.spot)
    delete d.spot
    await putDevice(id, d)
    n++
  }
  return n
}
/** Whether the device chose to get this kind of reminder for the spot. Skip, cleanup and test always go. */
export const wants = (spot, kind) => {
  // The best time to move (DODGER-259) goes with the night-before choice.
  const k = kind === 'best' ? 'nightBefore' : kind
  return !(k in KIND_DEFAULTS) || spot.kinds?.[k] !== false
}
const KIND_DEFAULTS = { nightBefore: true, soon: true, now: true }
/** The choices from a request: three booleans, anything missing counts as on; null if malformed. */
export function cleanKinds(v) {
  if (v == null) return { ...KIND_DEFAULTS }
  if (typeof v !== 'object' || Array.isArray(v)) return null
  const out = { ...KIND_DEFAULTS }
  for (const k of Object.keys(KIND_DEFAULTS)) {
    if (v[k] === undefined) continue
    if (typeof v[k] !== 'boolean') return null
    out[k] = v[k]
  }
  return out
}
/** Each reminder's job kind, in order: its own kind, or `skip-0`, `skip-1`… for the skips. */
function jobKinds(reminders) {
  let n = 0
  return reminders.map((r) => (r.kind === 'skip' ? `skip-${n++}` : r.kind))
}
/** The reminder a job sends. */
const reminderFor = (spot, kind) => spot.reminders[jobKinds(spot.reminders).indexOf(kind)]
const member = (j) => `${j.id}|${j.version}|${j.kind}`
const parseMember = (m) => {
  const [id, version, kind] = m.split('|')
  return { id, version, kind: kind }
}
/** Queue one job with QStash for its exact time. The dedup id makes a repeat publish (cron re-run) a no-op. */
async function publish(job, at) {
  const res = await qstash().publishJSON({
    url: origin() + SEND_PATH,
    body: job,
    notBefore: Math.ceil(Math.max(at, Date.now()) / 1000),
    deduplicationId: `${job.id}-${job.version}-${job.kind}-${job.snooze ?? 0}`.replace(/[^\w-]/g, '_'),
    retries: 2,
  })
  return res.messageId
}
/**
 * Queue every future reminder the device wants (and the spot's cleanup at the deadline); returns the spot with
 * handles filled in.
 */
/** @param {string} id @param {Spot} spot @returns {Promise<Spot>} */
export async function schedule(id, spot) {
  const now = Date.now()
  const queued = []
  const waiting = []
  const jobs = [
    ...jobKinds(spot.reminders)
      .map((kind, i) => ({ kind, at: Date.parse(spot.reminders[i].at), wanted: wants(spot, spot.reminders[i].kind) }))
      .filter((j) => j.wanted),
    { kind: 'cleanup', at: Date.parse(spot.deadline) + 60_000 },
  ].filter((j) => j.at > now - 60_000)
  for (const j of jobs) {
    const job = { id, version: spot.version, kind: j.kind }
    if (j.at - now <= QUEUE_AHEAD_MS) queued.push(await publish(job, j.at))
    else {
      await redis().zadd(DUE, { score: j.at, member: member(job) })
      waiting.push(member(job))
    }
  }
  return { ...spot, queued, waiting }
}
/** Best-effort cancel. Anything that slips through is dropped by the sender, which checks the spot's version. */
export async function unschedule(spot) {
  if (spot.waiting.length) await redis().zrem(DUE, ...spot.waiting)
  if (spot.queued.length)
    await qstash()
      .messages.cancel(spot.queued)
      .catch(() => {})
}
/** Called daily: move reminders that are now within QStash's reach from the sorted set to QStash. */
export async function promoteDue() {
  const until = Date.now() + QUEUE_AHEAD_MS
  const due = await redis().zrange(DUE, 0, until, { byScore: true, withScores: true })
  let promoted = 0
  let dropped = 0
  for (let i = 0; i < due.length; i += 2) {
    const m = due[i]
    const at = Number(due[i + 1])
    const job = parseMember(m)
    const d = await getDevice(job.id)
    if (d?.spot?.version === job.version) {
      const msg = await publish(job, at)
      d.spot.queued.push(msg)
      d.spot.waiting = d.spot.waiting.filter((w) => w !== m)
      await putDevice(job.id, d)
      promoted++
    } else dropped++
    await redis().zrem(DUE, m)
  }
  return { promoted, dropped }
}
/**
 * Snooze a reminder 10 minutes (Android's notification button). At most three times. Never the 10-minute reminder:
 * it would come back at the ticket time (push-sw.js leaves the button off it, but an old service worker may not).
 */
export async function snooze(id, version, kind) {
  if (kind === 'now' || kind.startsWith('skip')) return false
  const n = await redis().incr(`snooze:${id}:${version}:${kind}`)
  await redis().expire(`snooze:${id}:${version}:${kind}`, 86_400)
  if (n > 3) return false
  await publish({ id, version, kind, snooze: n }, Date.now() + 10 * 60_000)
  return true
}
/** Deliver one queued job. Idempotent: a reminder is claimed with SET NX before it goes out. */
/** @param {Job} job */
export async function deliver(job) {
  const d = await getDevice(job.id)
  if (!d?.spot || d.spot.version !== job.version) return 'stale'
  if (job.kind === 'cleanup') {
    // The move-by time has passed: forget the spot, keep the subscription.
    delete d.spot
    await putDevice(job.id, d)
    return 'sent'
  }
  const r = reminderFor(d.spot, job.kind)
  if (!r) return 'stale'
  // Turned off since it was queued (a cancel that didn't land).
  if (!wants(d.spot, r.kind)) return 'off'
  const claim = await redis().set(`sent:${job.id}:${job.version}:${job.kind}:${job.snooze ?? 0}`, 1, {
    nx: true,
    ex: 8 * 86_400,
  })
  if (claim !== 'OK') return 'duplicate'
  return push(job.id, d, {
    title: r.title,
    body: r.body,
    url: r.path,
    kind: r.kind,
    // A skip has nothing to snooze and no move to confirm, and mustn't replace a move reminder on screen.
    tag: `${r.kind === 'skip' || r.kind === 'trip' ? r.kind : 'move'}-${d.spot.carId}`,
    version: job.version,
    actions: r.kind !== 'skip' && d.platform !== 'ios',
  })
}
export async function push(id, d, payload) {
  vapid()
  try {
    // The Mixpanel project token (public; it's in the app bundle too) lets the service worker count the delivery.
    const mp = process.env.VITE_MIXPANEL_TOKEN || undefined
    await webpush.sendNotification(d.sub, JSON.stringify({ ...payload, deviceId: id, mp }), {
      TTL: 60 * 60,
      urgency: 'high',
    })
    return 'sent'
  } catch (e) {
    const status = e.statusCode
    // The browser dropped this subscription: forget the device.
    if (status === 404 || status === 410) {
      await deleteDevice(id)
      return 'gone'
    }
    console.error('push failed', status, e.message)
    return 'error'
  }
}
// ---------- Request helpers ----------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const validId = (s) => typeof s === 'string' && UUID.test(s)
/** Only the browsers' own push services, so the server can't be pointed at an arbitrary URL. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
]
export function validSub(s) {
  const sub = s
  if (!sub || typeof sub.endpoint !== 'string' || !sub.keys?.p256dh || !sub.keys?.auth) return false
  try {
    const u = new URL(sub.endpoint)
    return u.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(u.hostname))
  } catch {
    return false
  }
}
export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
export async function readJson(req, max = 16_000) {
  const text = await req.text()
  if (text.length > max) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
/**
 * Limits on the public endpoints, so a script can't use up the free Redis and QStash quotas and stop real reminders.
 * Per IP (mobile carriers share IPs, so these are generous), per device, and a daily ceiling across everyone for
 * the things that cost QStash messages. Raise the daily ceilings as the beta grows.
 */
export const LIMITS = {
  ipHour: 120, // all push calls from one IP in an hour
  spotsPerDevice: 40, // spot changes per device per day
  spotsPerDay: 400, // spot changes per day across everyone (4 QStash messages each, more around holidays)
  newDevicesPerDay: 300, // first-time subscriptions per day across everyone
  testsPerIpHour: 10,
  waitlistIpHour: 5,
  waitlistPerDay: 500,
  signPhotosIpHour: 20, // sign photos from one IP in an hour
  signPhotosPerDay: 1000, // sign photos per day across everyone
}

/** The caller's IP, hashed so no address is stored. */
export function clientKey(req) {
  const ip = (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown').trim()
  return createHash('sha256').update(ip).digest('base64url').slice(0, 16)
}

/**
 * Fixed-window counter in Redis: the call is allowed while this key has been counted at most `max` times in the
 * current `windowS`. Returns a 429 response once over, otherwise null. Fails open on a Redis error, so a Redis hiccup
 * never blocks real users.
 */
export async function rateLimit(name, id, max, windowS) {
  const k = `rl:${name}:${id}:${Math.floor(Date.now() / 1000 / windowS)}`
  try {
    const n = await redis().incr(k)
    if (n === 1) await redis().expire(k, windowS)
    if (n > max) return json({ error: 'too many requests' }, 429)
  } catch {
    // fail open
  }
  return null
}

/** The per-IP hourly limit shared by the push endpoints. */
export const ipLimit = (req) => rateLimit('ip', clientKey(req), LIMITS.ipHour, 3600)

export const notConfigured = () => {
  const missing = missingConfig()
  return missing.length ? json({ error: 'push not configured', missing }, 503) : null
}
/** Verify a QStash callback against the exact URL it was published to. */
export async function verifyQstash(req, body) {
  const receiver = new Receiver({
    currentSigningKey: env('QSTASH_CURRENT_SIGNING_KEY'),
    nextSigningKey: env('QSTASH_NEXT_SIGNING_KEY'),
  })
  const signature = req.headers.get('upstash-signature')
  if (!signature) return false
  try {
    return await receiver.verify({ signature, body, url: origin() + new URL(req.url).pathname })
  } catch {
    return false
  }
}
