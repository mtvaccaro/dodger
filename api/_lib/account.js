/**
 * Accounts: the signed-in user's preferences, current car and move history in Postgres, behind /api/me. The device
 * stays the source of truth; these are the server copy that sync (src/store/sync.ts, later) reads and writes.
 *
 * Shapes on the wire: prefs are `{ data, updatedAt }` where data is the app's Prefs object; a car is the app's
 * ParkedCar (dates as ISO strings), and a history entry is a car plus `leftAt` and `ticket`.
 */
import { authDeletes, missingAuthConfig, sessionUser } from './auth.js'
import { missingDbConfig, sql } from './db.js'
import {
  clearUserSpots,
  deleteUserDevices,
  json,
  linkDevice,
  unlinkDevice,
  missingConfig as missingPushConfig,
  rateLimit,
} from './push.js'

/** Biggest JSON body accepted, and biggest stored object. Prefs with painted squares are the largest, a few KB. */
export const MAX_BODY = 64_000
export const HISTORY_PAGE = 50
/** Calls per user per hour, so one runaway client can't use up the free database's compute. */
const USER_HOUR = 600

/** The env vars accounts need that aren't set. */
export const missingConfig = () => [...missingAuthConfig(), ...missingDbConfig()]

export const notConfigured = () => {
  const missing = missingConfig()
  return missing.length ? json({ error: 'accounts not configured', missing }, 503) : null
}

/**
 * A push call (subscribe, spot) says who the device belongs to. Signed in, the device is listed under its user, so
 * a car moved on another phone cancels its reminders. Sent with no session (signed out, or the session ended), it
 * comes off the list of the user it was under. `unlink` (sign-out, sent with the session that's ending) takes it off
 * too. Returns the user id to keep on the device record (`userId`), or null for none. Never fails the push call:
 * when accounts aren't set up, or the token can't be checked, the record keeps what it had.
 * @param {Request} req @param {string} deviceId @param {{ userId?: string | null } | null} device
 * @param {{ unlink?: boolean }} [o]
 * @returns {Promise<string | null>}
 */
export async function linkIfSignedIn(req, deviceId, device, o = {}) {
  const had = device?.userId ?? null
  if (missingConfig().length) return had
  try {
    if (!req.headers.get('authorization')) {
      if (had) await unlinkDevice(had, deviceId)
      return null
    }
    const who = await sessionUser(req)
    if (!who) return had
    if (had && had !== who.id) await unlinkDevice(had, deviceId)
    if (o.unlink) {
      await unlinkDevice(who.id, deviceId)
      return null
    }
    await linkDevice(who.id, deviceId)
    return who.id
  } catch (e) {
    console.warn('linkIfSignedIn', e)
    return had
  }
}

/**
 * Reminders on the user's other phones for cars that aren't current any more: cancelled, best effort. `keep` is the
 * current car's id; `left`, the car that just left. With `faceId`, reminders for the current car on another block go
 * too: the spot was corrected (My car is somewhere else), and each phone sends the new block's when sync brings it.
 * @param {string} userId @param {{ left?: string, keep?: string, faceId?: string }} o
 */
export async function clearStaleReminders(userId, { left, keep, faceId }) {
  if (missingPushConfig().length) return
  try {
    await clearUserSpots(userId, (spot) =>
      left ? spot.carId === left : spot.carId !== keep || (!!faceId && spot.faceId !== faceId),
    )
  } catch (e) {
    console.warn('clearStaleReminders', e)
  }
}

const iso = (v) => (v == null ? null : new Date(v).toISOString())
const redisOn = () => !!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)

/**
 * Check the request: configured, signed in, account not deleted, under the rate limit. Returns the user row, or the
 * Response to send instead.
 * @param {Request} req @param {{ allowDeleted?: boolean }} [o]
 * @returns {Promise<{ user: { id: string, email: string | null, createdAt: string, deletedAt: string | null } } | { res: Response }>}
 */
export async function signedIn(req, o = {}) {
  const off = notConfigured()
  if (off) return { res: off }
  const who = await sessionUser(req)
  if (!who) return { res: json({ error: 'sign in' }, 401) }
  if (redisOn()) {
    const limited = await rateLimit('me', who.id, USER_HOUR, 3600)
    if (limited) return { res: limited }
  }
  const user = await ensureUser(who.id, who.email)
  if (user.deletedAt && !o.allowDeleted) return { res: json({ error: 'account deleted' }, 410) }
  return { user }
}

/** The user's row, created on their first call. */
export async function ensureUser(id, email) {
  let [row] = await sql()`select id, email, created_at, deleted_at from users where id = ${id}`
  if (!row) {
    await sql()`insert into users (id, email) values (${id}, ${email}) on conflict (id) do nothing`
    ;[row] = await sql()`select id, email, created_at, deleted_at from users where id = ${id}`
  }
  return { id: row.id, email: row.email, createdAt: iso(row.created_at), deletedAt: iso(row.deleted_at) }
}

const carOut = (r) => r && { ...r.data, id: r.id }
const historyOut = (r) => ({ ...r.data, id: r.id, leftAt: iso(r.left_at), ticket: r.ticket })

/**
 * Everything the server has for the user: prefs, the current car and a page of history, newest move first. Pass the
 * previous page's `nextBefore` as `before` for the next page.
 * @param {string} userId @param {{ before?: string | null, limit?: number }} [o]
 */
export async function readAll(userId, o = {}) {
  const limit = Math.min(Math.max(o.limit ?? HISTORY_PAGE, 1), 200)
  const before = o.before ?? null
  const [prefs] = await sql()`select data, updated_at from prefs where user_id = ${userId}`
  const [car] = await sql()`select id, data from cars where user_id = ${userId} and left_at is null`
  const rows = await sql()`
    select id, data, left_at, ticket from cars
    where user_id = ${userId} and left_at is not null and (${before}::timestamptz is null or left_at < ${before}::timestamptz)
    order by left_at desc, id desc
    limit ${limit + 1}`
  const page = rows.slice(0, limit)
  return {
    prefs: prefs ? { data: prefs.data, updatedAt: iso(prefs.updated_at) } : null,
    car: carOut(car) ?? null,
    history: page.map(historyOut),
    nextBefore: rows.length > limit ? iso(page[page.length - 1].left_at) : null,
  }
}

/**
 * Save the whole prefs object if it's newer than the server's copy (last write wins, by updatedAt). Returns whether
 * it was saved and the copy the server now holds.
 */
export async function writePrefs(userId, data, updatedAt) {
  const saved = await sql()`
    insert into prefs (user_id, data, updated_at) values (${userId}, ${data}, ${updatedAt})
    on conflict (user_id) do update set data = excluded.data, updated_at = excluded.updated_at
    where prefs.updated_at < excluded.updated_at
    returning user_id`
  const [now] = await sql()`select data, updated_at from prefs where user_id = ${userId}`
  return { saved: saved.length > 0, prefs: { data: now.data, updatedAt: iso(now.updated_at) } }
}

const UNIQUE = '23505'

/**
 * Make `car` the current car. A different current car that was parked earlier becomes history (left when this one
 * was parked, ticket unknown); one parked later wins, and this answers 'older'. A car already in history can't come
 * back: 'left'.
 * @returns {Promise<{ result: 'saved' | 'older' | 'left', car: object | null }>}
 */
export async function writeCar(userId, car) {
  const parkedAt = car.parkedAt
  try {
    const [, saved] = await sql().transaction([
      sql()`
        update cars set left_at = ${parkedAt}, ticket = null
        where user_id = ${userId} and left_at is null and id <> ${car.id} and parked_at < ${parkedAt}`,
      sql()`
        insert into cars (user_id, id, data, parked_at) values (${userId}, ${car.id}, ${car}, ${parkedAt})
        on conflict (user_id, id) do update set data = excluded.data, parked_at = excluded.parked_at
        where cars.left_at is null
        returning id`,
    ])
    if (saved.length) return { result: 'saved', car }
    return { result: 'left', car: await currentCar(userId) }
  } catch (e) {
    // Another current car, parked later, holds the one-current-car index.
    if (e?.code === UNIQUE) return { result: 'older', car: await currentCar(userId) }
    throw e
  }
}

async function currentCar(userId) {
  const [r] = await sql()`select id, data from cars where user_id = ${userId} and left_at is null`
  return carOut(r) ?? null
}

/**
 * Move the current car to history. Repeating it is fine. With `car`, a car the server never had is added straight
 * to history (a device uploading its past moves). A car already in history with its ticket unknown (retired when
 * another phone saved a newer car) takes this ticket answer.
 * @returns {Promise<'left' | 'already' | 'added' | 'missing'>}
 */
export async function leaveCar(userId, id, leftAt, ticket, car) {
  const moved = await sql()`
    update cars set left_at = ${leftAt}, ticket = ${ticket}
    where user_id = ${userId} and id = ${id} and left_at is null
    returning id`
  if (moved.length) return 'left'
  const [had] = await sql()`select left_at, ticket from cars where user_id = ${userId} and id = ${id}`
  if (had) {
    // Retired by the server when another phone saved a newer car, ticket unknown: take this phone's answer.
    if (had.ticket === null && typeof ticket === 'boolean')
      await sql()`update cars set ticket = ${ticket} where user_id = ${userId} and id = ${id} and ticket is null`
    return 'already'
  }
  if (!car) return 'missing'
  await sql()`
    insert into cars (user_id, id, data, parked_at, left_at, ticket)
    values (${userId}, ${id}, ${car}, ${car.parkedAt}, ${leftAt}, ${ticket})
    on conflict (user_id, id) do nothing`
  return 'added'
}

/**
 * Delete the account: prefs and cars, the email, the sign-in (user, sessions) in the auth tables, then the user's push
 * devices and their queued reminders. Ending the sessions signs out every device at once. The users row stays as a
 * bare tombstone (id and deleted_at). The same email can sign up again later, as a new user.
 * @param {string} userId @param {string[]} [deviceIds] the calling device, which may not be linked yet
 */
export async function deleteAccount(userId, deviceIds = []) {
  await sql().transaction([
    sql()`delete from cars where user_id = ${userId}`,
    sql()`delete from prefs where user_id = ${userId}`,
    sql()`update users set email = null, deleted_at = coalesce(deleted_at, now()) where id = ${userId}`,
    ...authDeletes(sql(), userId),
  ])
  const devices = missingPushConfig().length ? 0 : await deleteUserDevices(userId, deviceIds)
  return { devices }
}

// ---------- Validation ----------

const DAY = 86_400_000
/** An ISO time no more than a day ahead of the server's clock; null otherwise. */
export function time(v) {
  if (typeof v !== 'string' || v.length > 40) return null
  const t = Date.parse(v)
  return Number.isFinite(t) && t < Date.now() + DAY && t > Date.UTC(2020, 0, 1) ? new Date(t).toISOString() : null
}

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

/** A car from a request: an object with a short id and a parkedAt time. Returned with parkedAt normalized. */
export function cleanCar(v) {
  if (!isObject(v) || typeof v.id !== 'string' || !/^[\w-]{1,40}$/.test(v.id)) return null
  const parkedAt = time(v.parkedAt)
  return parkedAt ? { ...v, parkedAt } : null
}

export const cleanPrefs = (v) => (isObject(v) ? v : null)
