import type { DisqualifyReason } from '../engine/types.ts'

const TZ = 'America/New_York'
const DAY_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
})
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })

/** "3rd Street → 4th Street", or just the one cross street when the block has only one. */
export function blockSpan(f: { from: string; to: string }): string {
  return f.from && f.to ? `${f.from} → ${f.to}` : f.from || f.to
}

/**
 * A move time in a sentence: fmtMoveTime, with "not in the next 45 days" for none. One format for move times
 * everywhere (docs/design-system.md).
 */
export function fmtWhen(d: Date | null, now = new Date()): string {
  return d ? fmtMoveTime(d, now) : 'not in the next 45 days'
}

export const fmtTime = (d: Date) => TIME.format(d)

const DAY_KEY = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
/** A time just past: "9:21 PM" today, "Sat 9:21 PM" before today. */
export function fmtPast(d: Date, now = new Date()): string {
  return DAY_KEY.format(d) === DAY_KEY.format(now) ? TIME.format(d) : DAY_TIME.format(d)
}

const SHORT_DATE = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' })
const SHORT_DATE_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
/** A move time that keeps its time: "Thu 11:30 AM" within a week, otherwise "Dec 28, 11:30 AM". */
export function fmtMoveTime(d: Date | null, now = new Date()): string {
  if (!d) return '45+ days'
  return d.getTime() - now.getTime() < 6.5 * 86400_000 ? DAY_TIME.format(d) : SHORT_DATE_TIME.format(d)
}

/**
 * fmtMoveTime split for a big display: ["Thu 11:30 AM", null] within a week, otherwise ["Dec 28", "11:30 AM"], so the
 * time can go small beside the date and the line still fits a phone.
 */
export function fmtMoveTimeParts(d: Date, now = new Date()): [string, string | null] {
  return d.getTime() - now.getTime() < 6.5 * 86400_000
    ? [DAY_TIME.format(d), null]
    : [SHORT_DATE.format(d), TIME.format(d)]
}

/** fmtWhen for tight spaces: "Thu 11:30 AM" within a week, otherwise just "Jan 7". */
export function fmtWhenShort(d: Date | null, now = new Date()): string {
  if (!d) return '45+ days'
  return d.getTime() - now.getTime() < 6.5 * 86400_000 ? DAY_TIME.format(d) : SHORT_DATE.format(d)
}

/**
 * How long, in one format everywhere (the glossary's "Good for 5d 11h"): "40 min", "5h", "2d 6h", "6d", and "45+ days"
 * for no limit. Under a day it counts hours. `down` for a running clock, which never shows time it hasn't had.
 */
export function durationParts(hours: number, round: 'nearest' | 'down' = 'nearest'): [number, 'min' | 'h' | 'd'][] {
  const r = round === 'down' ? Math.floor : Math.round
  const h = Math.max(0, hours)
  if (h < 1) return [[Math.max(round === 'down' ? 0 : 1, r(h * 60)), 'min']]
  const whole = r(h)
  if (whole < 24) return [[whole, 'h']]
  const d = Math.floor(whole / 24)
  const rest = whole % 24
  return rest
    ? [
        [d, 'd'],
        [rest, 'h'],
      ]
    : [[d, 'd']]
}
export function fmtDuration(hours: number, round: 'nearest' | 'down' = 'nearest'): string {
  if (!isFinite(hours)) return '45+ days'
  return durationParts(hours, round)
    .map(([n, u]) => (u === 'min' ? `${n} min` : `${n}${u}`))
    .join(' ')
}

/** How long a block stays legal: "5d 11h". */
export const fmtRunway = (hours: number) => fmtDuration(hours)

/** "Carroll Street" → "Carroll St", to keep a street on one line. */
export const shortStreet = (s: string) =>
  s
    .replace(/\bStreet\b/g, 'St')
    .replace(/\bAvenue\b/g, 'Ave')
    .replace(/\bPlace\b/g, 'Pl')
    .replace(/\bRoad\b/g, 'Rd')

/** A stay, rounded down so a running clock never shows time it hasn't had: "40 min", "5h", "2d 6h", "6d". */
export const fmtStay = (hours: number) => fmtDuration(hours, 'down')

export const fmtWalk = (minutes: number) => `${Math.max(1, Math.round(minutes))} min walk`

/**
 * What Dodger's rules rest on, for wherever a driver judges a block: DOT's sign data can be wrong or missing, so the
 * posted sign decides.
 */
export const DATA_NOTE = 'Rules come from DOT’s sign data, which can be wrong or missing. The posted sign wins.'

/** A block with no rules on file in an area with almost no sweeping (markNoSweepAreas): treated as unswept. */
export const NO_SWEEP_LINE = 'No sweeping in this area'

/** Why a block side is never offered, as a short label. */
export const REASON_LABEL: Record<DisqualifyReason, string> = {
  noStanding: 'No standing',
  noStopping: 'No stopping',
  noParking: 'No parking',
  reserved: 'Reserved',
  commercial: 'Commercial',
  noData: 'No rules on file',
  notParking: 'Not a place to park',
}

const KIND: Record<string, string> = {
  cleaning: 'street cleaning',
  meter: 'meters',
  noParking: 'no parking',
  noStanding: 'no standing',
  noStopping: 'no stopping',
  commercial: 'loading zone',
  reserved: 'reserved parking',
}
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const clock = (m: number) => {
  const h = Math.floor(m / 60) % 24
  const mm = m % 60
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}
/** Minutes after midnight as "7 AM", "4:30 PM". */
export const fmtClock = clock

/** "no standing, school days 7 AM–4 PM" */
export function fmtRule(r: {
  kind: string
  anytime: boolean
  days: number[]
  start: number
  end: number
  schoolDays?: boolean
}) {
  if (r.anytime) return `${KIND[r.kind] ?? r.kind} anytime`
  const days = r.schoolDays
    ? 'school days'
    : r.days.length === 7
      ? 'daily'
      : r.days.length === 5 && [1, 2, 3, 4, 5].every((d) => r.days.includes(d))
        ? 'Mon–Fri'
        : dayRanges(r.days)
  return `${KIND[r.kind] ?? r.kind}, ${days} ${clock(r.start)}–${clock(r.end)}`
}

/** What a metered curb asks of you: when to pay, and the meter hours. */
export function fmtMeter(
  m: {
    rules: Parameters<typeof fmtRule>[0][]
    payFrom: Date | null
    payUntil: Date | null
    savesMinutes?: number | null
  },
  now = new Date(),
) {
  const when =
    m.payFrom && m.payFrom <= now
      ? `Pay the meter now${m.payUntil ? `, until ${fmtTime(m.payUntil)}` : ''}.`
      : m.payFrom
        ? `Free until ${fmtWhen(m.payFrom, now)}, then pay the meter.`
        : 'Pay the meter while it runs.'
  const hours = m.rules.map((r) => fmtRule(r).replace(/^meters, /, '')).join('; ')
  const saves = m.savesMinutes && m.savesMinutes >= 3 ? ` Saves about ${m.savesMinutes} min over the free spots.` : ''
  return `${when} Meters run ${hours}.${saves}`
}

/** Which end of the block a stretch sits at, for "park toward the 6th Avenue end". */
export function fmtStretchEnd(s: { fromM: number; toM: number }, face: { from: string; to: string; curbM: number }) {
  if (s.fromM <= 10 && s.toM < face.curbM) return `toward the ${face.from} end`
  if (s.toM >= face.curbM && s.fromM > 10) return `toward the ${face.to} end`
  return 'mid-block'
}

/** [1, 2, 3, 4, 5, 6] → "Mon–Sat"; [1, 4] → "Mon, Thu". */
function dayRanges(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b)
  const runs: number[][] = []
  for (const d of sorted) {
    const run = runs.at(-1)
    if (run && d === run.at(-1)! + 1) run.push(d)
    else runs.push([d])
  }
  return runs
    .map((r) => (r.length >= 3 ? `${WEEKDAY[r[0]]}–${WEEKDAY[r.at(-1)!]}` : r.map((d) => WEEKDAY[d]).join(', ')))
    .join(', ')
}

/** How long ago: "35 min", "5h", "2d 3h". */
export const fmtAgo = (ms: number) => fmtDuration(ms / 3600_000, 'down')

const SHORT_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const dayDate = (key: string) => new Date(`${key}T12:00:00Z`)

/** "Mon, Jan 2" for a trip day ("YYYY-MM-DD"). */
export const fmtTripDay = (key: string) => SHORT_DAY.format(dayDate(key))
/** "Dec 26 – Jan 2". */
export const fmtTripDates = (t: { from: string; until: string }) => `${MONTH_DAY.format(dayDate(t.from))} – ${MONTH_DAY.format(dayDate(t.until))}`

const SHORT_WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' })
/** "9 PM" for 9:00 PM, "9:30 PM" otherwise: the rule hours' style (fmtClock), for a time range. */
const rangeClock = (d: Date) => TIME.format(d).replace(':00', '')

/** "Sun 1–3 PM", "Sun 11 AM–1 PM", or "Now until 3 PM" once the window is open. */
export function fmtBestWindow(b: { start: Date; end: Date }, now = new Date()): string {
  const end = rangeClock(b.end)
  if (b.start <= now) return `Now until ${end}`
  const start = rangeClock(b.start)
  const range = start.slice(-2) === end.slice(-2) ? `${start.slice(0, -3)}–${end}` : `${start}–${end}`
  return `${SHORT_WEEKDAY.format(b.start)} ${range}`
}

const DAY_DATE = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' })
/** "Sat, Jan 2": the day you're back, from a trip's end (midnight after that day). */
export const fmtTripEnd = (end: Date) => DAY_DATE.format(new Date(end.getTime() - 60_000))
