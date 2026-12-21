import { nyInstant, nyParts } from './time.ts'
import type { RuleKind } from './types.ts'

/**
 * The parking record on the Stats tab: the stay the car is in now, the month so far against last month, and personal
 * records. A stay only counts up to its move time, so no number here gets better by staying past it, and every count
 * either grows or holds: nothing resets to zero.
 */

/** A finished stay, as the record needs it. */
export type Stay = {
  place: string
  parkedAt: Date
  leftAt: Date
  /** When the car became ticketable; null when nothing applied within the horizon. */
  deadline: Date | null
  deadlineKind?: RuleKind | null
  ticket: boolean
}

const HOUR = 3600_000

/** Hours a stay was legal: from parking until the car left or the move time came, whichever was first. */
export function legalHours(s: Pick<Stay, 'parkedAt' | 'leftAt' | 'deadline'>): number {
  const end = s.deadline && s.deadline < s.leftAt ? s.deadline : s.leftAt
  return Math.max(0, (end.getTime() - s.parkedAt.getTime()) / HOUR)
}

export type LiveStay = {
  /** Hours parked so far. */
  hours: number
  /** Hours from parking to the move time; null when there's no move time. */
  totalHours: number | null
  /** How much of the legal window has gone, 0–1; null without a move time. */
  fraction: number | null
  /** The move time has passed and the car is still saved here. */
  overdue: boolean
}

/** The stay the car is in now. */
export function liveStay(car: { parkedAt: Date; deadline: Date | null }, now = new Date()): LiveStay {
  const hours = Math.max(0, (now.getTime() - car.parkedAt.getTime()) / HOUR)
  if (!car.deadline) return { hours, totalHours: null, fraction: null, overdue: false }
  const totalHours = Math.max(0, (car.deadline.getTime() - car.parkedAt.getTime()) / HOUR)
  const fraction = totalHours > 0 ? Math.min(1, hours / totalHours) : 1
  return { hours, totalHours, fraction, overdue: now > car.deadline }
}

/** A calendar month in New York; `month` is 1–12. */
export type Ym = { year: number; month: number }

export const monthOf = (d: Date): Ym => {
  const p = nyParts(d)
  return { year: p.year, month: p.month }
}
export const addMonths = ({ year, month }: Ym, n: number): Ym => {
  const i = year * 12 + (month - 1) + n
  return { year: Math.floor(i / 12), month: (i % 12) + 1 }
}
const monthIndex = (m: Ym) => m.year * 12 + m.month - 1
const daysIn = ({ year, month }: Ym) => new Date(Date.UTC(year, month, 0)).getUTCDate()

/**
 * One day on the month strip: the car was parked with Dodger that day, moved that day (parked too, with a notch), no
 * spot was saved (unknown: never shown as a miss), or the day hasn't come yet.
 */
export type DayMark = 'parked' | 'moved' | 'none' | 'future'

export type MonthSummary = Ym & {
  days: DayMark[]
  /** Moves recorded in Dodger that month. */
  moves: number
  /** Average legal stay of the moves that month, in days; null with no moves. */
  daysPerSpot: number | null
  /** Any spot was saved during the month. */
  hasData: boolean
}

/** A month of stays: the day strip, the moves and the average stay. `current` is the car's spot now, if any. */
export function monthSummary(
  history: Stay[],
  current: { parkedAt: Date } | null,
  ym: Ym,
  now = new Date(),
): MonthSummary {
  const spans: [number, number][] = history.map((s) => [s.parkedAt.getTime(), s.leftAt.getTime()])
  if (current) spans.push([current.parkedAt.getTime(), now.getTime()])
  const days: DayMark[] = []
  for (let d = 1; d <= daysIn(ym); d++) {
    const from = nyInstant(ym.year, ym.month, d).getTime()
    const to = Math.min(nyInstant(ym.year, ym.month, d + 1).getTime(), now.getTime())
    if (from > now.getTime()) {
      days.push('future')
      continue
    }
    const moved = history.some((s) => s.leftAt.getTime() >= from && s.leftAt.getTime() < to)
    const parked = moved || spans.some(([a, b]) => a < to && b >= from)
    days.push(moved ? 'moved' : parked ? 'parked' : 'none')
  }
  const left = history.filter((s) => monthIndex(monthOf(s.leftAt)) === monthIndex(ym))
  return {
    ...ym,
    days,
    moves: left.length,
    daysPerSpot: left.length ? left.reduce((a, s) => a + legalHours(s), 0) / left.length / 24 : null,
    hasData: days.some((d) => d === 'parked' || d === 'moved'),
  }
}

export type Records = {
  /** The longest legal stay that ended without a ticket. */
  longestStay: { hours: number; place: string; leftAt: Date } | null
  /**
   * The fewest moves in a complete month with spots saved. The month of the first spot doesn't count (it started part
   * way through), nor does this month (it isn't over), so the record can't flip day to day.
   */
  fewestMoves: (Ym & { moves: number }) | null
  /** Moves away from a street-cleaning spot, and how many of them came before the sweep. */
  beforeSweep: { before: number; of: number }
}

export function records(history: Stay[], current: { parkedAt: Date } | null, now = new Date()): Records {
  let longestStay: Records['longestStay'] = null
  for (const s of history) {
    if (s.ticket) continue
    const hours = legalHours(s)
    if (!longestStay || hours > longestStay.hours) longestStay = { hours, place: s.place, leftAt: s.leftAt }
  }

  const starts = [...history.map((s) => s.parkedAt), ...(current ? [current.parkedAt] : [])]
  let fewestMoves: Records['fewestMoves'] = null
  if (starts.length) {
    const first = monthOf(new Date(Math.min(...starts.map((d) => d.getTime()))))
    const thisMonth = monthIndex(monthOf(now))
    for (let ym = addMonths(first, 1); monthIndex(ym) < thisMonth; ym = addMonths(ym, 1)) {
      const m = monthSummary(history, current, ym, now)
      if (m.hasData && (!fewestMoves || m.moves < fewestMoves.moves)) fewestMoves = { ...ym, moves: m.moves }
    }
  }

  const sweeps = history.filter((s) => s.deadlineKind === 'cleaning' && s.deadline)
  return {
    longestStay,
    fewestMoves,
    beforeSweep: { before: sweeps.filter((s) => s.leftAt <= s.deadline!).length, of: sweeps.length },
  }
}

export type RecordKind = 'longest_stay' | 'fewest_moves_month'

/** Records that `after` sets over `before`, and whether each is the first of its kind. */
export function newRecords(before: Records, after: Records): { kind: RecordKind; first: boolean }[] {
  const out: { kind: RecordKind; first: boolean }[] = []
  if (after.longestStay && (!before.longestStay || after.longestStay.hours > before.longestStay.hours))
    out.push({ kind: 'longest_stay', first: !before.longestStay })
  if (after.fewestMoves && (!before.fewestMoves || after.fewestMoves.moves < before.fewestMoves.moves))
    out.push({ kind: 'fewest_moves_month', first: !before.fewestMoves })
  return out
}
