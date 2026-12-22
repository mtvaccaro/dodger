/**
 * Live alternate side parking status, so a snow or emergency suspension reaches drivers without them telling us.
 *
 * Source: NYC 311's day calendar, the JSON that portal.311.nyc.gov's own status widget loads. It needs no key and
 * takes any date, and it carries the same entries as the keyed NYC API portal product (GetCalendar): holidays from
 * DOT's calendar and the snow and emergency calls 311 adds as they're announced. It's undocumented, so parsing is
 * strict and anything unexpected counts as "no news" (the bundled calendar still applies). A suspension can cover
 * some boroughs only, so each day keeps the boroughs it covers (api/_lib/boroughs.js).
 *
 * A QStash message chain polls every 30 minutes from 5 AM to midnight New York time; the daily cron restarts it if
 * it ever breaks. Each poll stores the next three days in Redis (`asp:status`, read by GET /api/asp) and pushes
 * "No sweeping tomorrow" to every parked device whose move time falls on a newly suspended day in its spot's
 * borough, cancelling the move reminders the server had queued for it. It finds those devices through the sweep
 * index (`asp:sweeps`, push.js), reading only the devices sweeping that day. Found between 10 PM and 6:30 AM, the push waits until 6:30 AM unless the
 * sweep starts before then. The app works out the new move time when it opens.
 */
import { Client } from '@upstash/qstash'
import { BOROUGHS, boroughOf, suspendedIn } from './boroughs.js'
import {
  getDevice,
  indexAllSpots,
  origin,
  pruneSweeps,
  push,
  putDevice,
  redis,
  schedule,
  SWEEPS,
  sweepsBetween,
  unschedule,
} from './push.js'

export const SOURCE_URL = 'https://portal.311.nyc.gov/home-cal/'
export const POLL_PATH = '/api/asp/poll'
const STATUS_KEY = 'asp:status'
const DAYS_AHEAD = 3
const SLOT_MS = 30 * 60_000
/** No polls between midnight and this New York hour. */
const FIRST_HOUR = 5
const BOROUGH_WORDS = /\b(manhattan|bronx|queens|staten island|brooklyn)\b/gi
/** Set once every device saved before the sweep index has been added to it. */
const INDEXED_KEY = 'asp:sweeps:indexed'

/**
 * @typedef {{ date: string, suspended: boolean, boroughs?: string[], reason: string, name: string,
 *   message: string }} DayStatus
 *   `date` is YYYY-MM-DD in New York; `suspended`: in at least one borough, and `boroughs` says which (all five for a
 *   citywide suspension; a day stored before this list existed meant Brooklyn, see suspendedIn). `reason` is what the
 *   app shows after "suspended for" ("snow", "Christmas Day"), or "Suspended" when 311 gives none.
 * @typedef {{ checkedAt: string, days: Record<string, DayStatus> }} Status
 */

const NY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
  minute: '2-digit',
  weekday: 'long',
})
/** New York calendar date, hour, minute and weekday of an instant. */
export function nyParts(t) {
  const p = Object.fromEntries(NY.formatToParts(new Date(t)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), weekday: p.weekday }
}

/** The instant of a New York wall-clock time on a date (New York is UTC−5 or UTC−4). */
export function nyAt(date, hour, minute) {
  const t = Date.parse(`${date}T00:00:00Z`) + ((hour + 5) * 60 + minute) * 60_000
  return nyParts(t).hour === hour ? t : t - 3_600_000
}

/** No called-off pushes from 10 PM to 6:30 AM: one found then waits until 6:30. */
const QUIET_FROM = 22 * 60
const QUIET_UNTIL = 6 * 60 + 30
/** When a push found at `now` may go: `now`, or 6:30 AM if that's quiet hours. */
export function afterQuiet(now) {
  const p = nyParts(now)
  const m = p.hour * 60 + p.minute
  if (m >= QUIET_FROM) return nyAt(addDays(p.date, 1), 6, 30)
  if (m < QUIET_UNTIL) return nyAt(p.date, 6, 30)
  return now
}

/** YYYY-MM-DD plus n days (calendar arithmetic, no time zone). */
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * Read one day's answer from 311. Suspended only when 311 says SUSPENDED and the message doesn't keep alternate
 * side in effect (a meters-only suspension); in the boroughs the message names, or all five when it names none.
 * @param {string} text the response body @param {string} date YYYY-MM-DD @returns {DayStatus}
 */
export function parseDay(text, date) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('311: no JSON')
  const j = JSON.parse(text.slice(start, end + 1))
  const [y, m, d] = date.split('-')
  if (typeof j.date !== 'string' || !j.date.startsWith(`${m}/${d}/${y}`)) throw new Error(`311: wrong date ${j.date}`)
  const asp = Array.isArray(j.results) && j.results.find((r) => r?.CalendarName === 'Alternate Side Parking')
  if (!asp) throw new Error('311: no ASP entry')
  const status = String(asp.CalendarDetailStatus ?? '').trim()
  const name = String(asp.CalendarDetailName ?? '').trim()
  const message = String(asp.CalendarDetailMessage ?? '').trim()
  const stillOn = /alternate side parking (is|are|remains?|will remain) in effect/i.test(message)
  const boroughs = /^suspended$/i.test(status) && !stillOn ? boroughsIn(message) : []
  const suspended = boroughs.length > 0
  return { date, suspended, boroughs, reason: suspended ? reasonOf(name, message) : '', name, message }
}

/**
 * The boroughs a suspension message covers: the ones it names ("in Queens and Staten Island"), all but the ones
 * after "except", or all five when it names none or says citywide.
 */
export function boroughsIn(message) {
  const named = (text) => [...text.matchAll(BOROUGH_WORDS)].map((x) => x[1].toLowerCase().replace(' ', '-'))
  const except = message.search(/\bexcept\b/i)
  if (except >= 0) {
    const out = named(message.slice(except))
    if (out.length) return BOROUGHS.filter((b) => !out.includes(b))
  }
  const these = named(message)
  if (!these.length || /citywide|all (five )?boroughs/i.test(message)) return [...BOROUGHS]
  return BOROUGHS.filter((b) => these.includes(b))
}

/** "snow" for weather calls, the holiday's name without its year, or "Suspended" when there's nothing to say. */
function reasonOf(name, message) {
  if (/\bsnow\b/i.test(`${message} ${name}`)) return 'snow'
  const due = message.match(/suspended (?:for|due to) ([^.]+)/i)?.[1]?.trim()
  // An emergency reads badly after "suspended for": just say it's suspended.
  if (due) return due.length <= 40 && !/emergenc/i.test(due) ? due.replace(/^the /i, '') : 'Suspended'
  const plain = name
    .replace(/\s*\d{1,2}\/\d{1,2}.*$/, '')
    .replace(/\s*\b20\d\d\b\s*/g, ' ')
    .trim()
  return plain && plain.length <= 40 && !/emergenc/i.test(plain) ? plain : 'Suspended'
}

/** @param {string} date YYYY-MM-DD @returns {Promise<DayStatus>} */
export async function fetchDay(date) {
  const [y, m, d] = date.split('-')
  const res = await fetch(`${SOURCE_URL}?today=${m}/${d}/${y}`, {
    headers: { 'User-Agent': 'Dodger street parking reminders (https://dodger.nyc)', Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`311: HTTP ${res.status}`)
  return parseDay(await res.text(), date)
}

/** @returns {Promise<Status | null>} */
export async function getStatus() {
  return (await redis().get(STATUS_KEY)) ?? null
}

const label = (date, today) => {
  if (date === today) return 'today'
  if (date === addDays(today, 1)) return 'tomorrow'
  return nyParts(Date.parse(`${date}T17:00:00Z`)).weekday
}

/** The push for a device whose move was called off. `street` is the spot's label; the push names the street only. */
export function calledOffPush(day, street, today) {
  const why = day.reason === 'Suspended' ? '' : ` for ${day.reason}`
  return {
    title: `No sweeping ${label(day.date, today)}`,
    body: `Alternate side parking is suspended${why}. Your car on ${street.split(',')[0]} can stay. Tap to see your new move time.`,
  }
}

/**
 * Check 311 for today and the next two days, store what it says, and tell every parked device whose move time
 * falls on a suspended day. A day 311 doesn't answer keeps what was stored before.
 */
export async function pollAsp(now = Date.now()) {
  const today = nyParts(now).date
  const dates = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i))
  const before = (await getStatus())?.days ?? {}
  const days = {}
  const errors = []
  for (const date of dates) {
    try {
      days[date] = await fetchDay(date)
    } catch (e) {
      errors.push(`${date}: ${e.message}`)
      if (before[date]) days[date] = before[date]
    }
  }
  /** @type {Status} */
  const status = { checkedAt: new Date(now).toISOString(), days }
  await redis().set(STATUS_KEY, status, { ex: 3 * 86_400 })
  const off = Object.values(days).filter((d) => d.suspended)
  const told = off.length ? await tellParked(off, now) : 0
  if (errors.length) console.error('asp poll', errors)
  return { suspended: off.map((d) => d.date), told, errors }
}

/**
 * Push to each device whose next sweep is one of `off` in its spot's borough and cancel the reminders queued for
 * it. Only spots the app marked as a sweep (`sweep: true`): a suspension doesn't lift other rules. Holidays never
 * match, since the app already moved those deadlines past them. Once per device and day. Reads only the devices
 * the sweep index lists for each day.
 */
async function tellParked(off, now) {
  await ensureIndexed()
  await pruneSweeps(now - 86_400_000)
  let told = 0
  for (const day of off) {
    const from = nyAt(day.date, 0, 0)
    const to = nyAt(addDays(day.date, 1), 0, 0) - 1
    for (const id of await sweepsBetween(Math.max(from, now + 1), to)) told += await tellOne(id, day, now)
  }
  return told
}

/** Add the devices saved before the sweep index to it, once. */
async function ensureIndexed() {
  if (await redis().get(INDEXED_KEY)) return
  await indexAllSpots()
  await redis().set(INDEXED_KEY, 1)
}

/** Tell one device its sweep on `day` is off, if it still is and the day is off in its borough. Returns 1 if told. */
async function tellOne(id, day, now) {
  const d = await getDevice(id)
  const spot = d?.spot
  if (!d) {
    // The record expired: nothing to keep in the index.
    await redis().zrem(SWEEPS, id)
    return 0
  }
  if (!spot?.sweep || spot.calledOff) return 0
  const due = Date.parse(spot.deadline)
  if (!(due > now) || nyParts(due).date !== day.date || !suspendedIn(day, boroughOf(spot))) return 0
  const claim = await redis().set(`aspsent:${id}:${day.date}`, 1, { nx: true, ex: 4 * 86_400 })
  if (claim !== 'OK') return 0
  await unschedule(spot)
  // A new version makes any reminder that slipped past the cancel stale; the app sends the next spot when it opens.
  const called = { ...spot, version: `${spot.version}-off`, calledOff: day.date, queued: [], waiting: [] }
  // Overnight it waits until 6:30 AM, unless the sweep starts before then. Its "today" or "tomorrow" is the day
  // it arrives.
  const quiet = afterQuiet(now)
  const at = quiet > now && quiet < due ? quiet : now
  const msg = calledOffPush(day, spot.label, nyParts(at).date)
  if (at > now) {
    // Held: it goes out as the spot's one reminder, through the usual queue (deliver checks the version).
    called.reminders = [{ kind: 'skip', at: new Date(at).toISOString(), ...msg, path: '/app/' }]
    d.spot = await schedule(id, called)
    await putDevice(id, d)
    return 1
  }
  called.reminders = []
  d.spot = called
  await putDevice(id, d)
  const r = await push(id, d, {
    ...msg,
    url: '/app/',
    kind: 'skip',
    tag: `skip-${spot.carId}`,
    version: called.version,
    actions: false,
  })
  return r === 'sent' ? 1 : 0
}

// ---------- Polling chain ----------

/** The next half-hour slot after `now`, skipping the hours after midnight. */
export function nextSlot(now = Date.now()) {
  let t = Math.floor(now / SLOT_MS) * SLOT_MS + SLOT_MS
  for (let i = 0; i < 12 && nyParts(t).hour < FIRST_HOUR; i++) t += SLOT_MS
  return t
}

let _qstash = null
const qstash = () =>
  (_qstash ??= new Client({ token: process.env.QSTASH_TOKEN?.trim(), baseUrl: process.env.QSTASH_URL?.trim() }))

/** Queue the poll for the next slot. Publishing the same slot twice is harmless: the first to run claims it. */
export async function scheduleNext(now = Date.now()) {
  const slot = nextSlot(now)
  await qstash().publishJSON({
    url: origin() + POLL_PATH,
    body: { slot },
    notBefore: Math.ceil(slot / 1000),
    deduplicationId: `asp-${slot}`,
    retries: 1,
  })
  return slot
}

/** Run the poll for one slot once; false if another message already ran it (so a doubled chain stops here). */
export async function claimSlot(slot) {
  return (await redis().set(`asp:slot:${slot}`, 1, { nx: true, ex: 86_400 })) === 'OK'
}
