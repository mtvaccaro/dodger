import type { Calendar } from './calendar.ts'
import { nyDay, nyInstant, type NyDay } from './time.ts'
import type { Rule } from './types.ts'

/** How far ahead to look. Beyond this a block-face counts as having an open-ended runway. */
export const HORIZON_DAYS = 45

export type Ticketable = { at: Date; rule: Rule }

/** Whether a rule is in force on a given New York day, after holidays and school calendars. */
/** `posted`: ignore ASP suspensions, i.e. would the sign apply that day going by the schedule alone. */
export function ruleActiveOn(rule: Rule, day: NyDay, cal: Calendar, posted = false): boolean {
  if (!rule.days.includes(day.weekday as Rule['days'][number])) return false
  if (rule.months) {
    const [a, b] = rule.months
    const inRange = a <= b ? day.month >= a && day.month <= b : day.month >= a || day.month <= b
    if (!inRange) return false
  }
  if (rule.schoolDays && !cal.isSchoolDay(day)) return false
  if (rule.kind === 'cleaning') return posted || !cal.isAspSuspended(day)
  // On major legal holidays only rules in force seven days a week still apply.
  if (cal.isMajorHoliday(day) && rule.days.length < 7) return false
  return true
}

function windowOn(rule: Rule, day: NyDay): [Date, Date] {
  const end = rule.end > rule.start ? rule.end : rule.end + 1440
  return [nyInstant(day.year, day.month, day.day, rule.start), nyInstant(day.year, day.month, day.day, end)]
}

/**
 * The next moment a car parked on this block-face from `from` onward would be ticketable.
 * Returns `from` itself if a rule is in force right now, or null if nothing applies within the horizon.
 */
export function nextTicketable(rules: Rule[], from: Date, cal: Calendar): Ticketable | null {
  let best: Ticketable | null = null
  // Start one day back so an overnight window that began yesterday is seen.
  for (let offset = -1; offset <= HORIZON_DAYS; offset++) {
    const day = nyDay(from, offset)
    for (const rule of rules) {
      if (rule.anytime || !ruleActiveOn(rule, day, cal)) continue
      const [start, end] = windowOn(rule, day)
      if (end <= from) continue
      const at = start <= from ? from : start
      if (!best || at < best.at) best = { at, rule }
    }
    // Windows on later days start later than anything found today (a window never exceeds 24 h).
    if (best && offset >= 0 && best.at < nyInstant(day.year, day.month, day.day, 1440)) return best
  }
  return best
}

/** If a street-cleaning window is in force at `at`, when it ends. Used for the "Just Swept" boost. */
export function activeCleaningEnd(rules: Rule[], at: Date, cal: Calendar): Date | null {
  for (let offset = -1; offset <= 0; offset++) {
    const day = nyDay(at, offset)
    for (const rule of rules) {
      if (rule.kind !== 'cleaning' || !ruleActiveOn(rule, day, cal)) continue
      const [start, end] = windowOn(rule, day)
      if (start <= at && at < end) return end
    }
  }
  return null
}

/** Hours of runway from `from`; Infinity when nothing applies within the horizon. */
export function runwayHours(rules: Rule[], from: Date, cal: Calendar): number {
  const t = nextTicketable(rules, from, cal)
  return t ? (t.at.getTime() - from.getTime()) / 3600_000 : Infinity
}

export type Sweep = { start: Date; end: Date }
/** A street cleaning window that was called off, and why ("Christmas Day", or "Suspended" for one you added). */
export type SkippedSweep = Sweep & { reason: string }

/**
 * The curb's next street cleaning from `from`, and the cleanings called off before it (Sundays aside). A
 * suspension in that list is why the car can stay longer than the posted schedule suggests.
 */
export function sweepOutlook(
  rules: Rule[],
  from: Date,
  cal: Calendar,
  days = HORIZON_DAYS,
): { next: Sweep | null; skipped: SkippedSweep[] } {
  const cleaning = rules.filter((r) => r.kind === 'cleaning' && !r.anytime).sort((a, b) => a.start - b.start)
  const skipped: SkippedSweep[] = []
  for (let offset = 0; offset <= days; offset++) {
    const day = nyDay(from, offset)
    for (const rule of cleaning) {
      const [start, end] = windowOn(rule, day)
      if (end <= from) continue
      if (ruleActiveOn(rule, day, cal)) return { next: { start, end }, skipped }
      // Would it have applied if street cleaning weren't suspended that day?
      if (ruleActiveOn(rule, day, cal, true) && day.weekday !== 0)
        skipped.push({ start, end, reason: cal.holidayName(day) ?? 'Suspended' })
    }
  }
  return { next: null, skipped }
}

/** The next window of any of `rules` that is in force at or after `from`, unclamped: `start` may be before `from`. */
export function nextWindow(rules: Rule[], from: Date, cal: Calendar): { start: Date; end: Date; rule: Rule } | null {
  let best: { start: Date; end: Date; rule: Rule } | null = null
  for (let offset = -1; offset <= HORIZON_DAYS; offset++) {
    const day = nyDay(from, offset)
    for (const rule of rules) {
      if (rule.anytime || !ruleActiveOn(rule, day, cal)) continue
      const [start, end] = windowOn(rule, day)
      if (end <= from) continue
      if (!best || start < best.start) best = { start, end, rule }
    }
    if (best && offset >= 0 && best.start < nyInstant(day.year, day.month, day.day, 1440)) return best
  }
  return best
}
