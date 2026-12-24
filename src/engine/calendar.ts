import { DEFAULT_CALENDAR, type CalendarData } from './calendarData.ts'
import type { NyDay } from './time.ts'

/** A day the city suspended alternate side parking, from 311's live status (api/asp). `reason`: "snow", a holiday. */
export type LiveSuspension = { date: string; reason: string }

/**
 * Changes layered over the bundled calendar. `live` comes from 311 through Dodger's server, never from the driver.
 * `addSuspensions` and `removeSuspensions` are older edits from Settings; the parked card drops added days on open.
 */
export type CalendarEdits = { addSuspensions?: string[]; removeSuspensions?: string[]; live?: LiveSuspension[] }

export type CalendarOptions = {
  /** Use the NYC public school calendar for SCHOOL DAYS signs. Off = every weekday counts as a school day. */
  schoolHolidays: boolean
  edits?: CalendarEdits
  data?: CalendarData
}

export class Calendar {
  private suspended = new Map<string, { name: string; major: boolean }>()
  private schoolClosed = new Set<string>()
  private schoolYears: { first: string; last: string }[]
  private readonly schoolHolidays: boolean
  /** Last date covered by the bundled ASP calendar; later dates fall back to Sundays-only. */
  readonly coveredThrough: string

  constructor(opts: CalendarOptions) {
    const data = opts.data ?? DEFAULT_CALENDAR
    for (const d of data.asp) this.suspended.set(d.date, { name: d.name, major: !!d.major })
    for (const d of opts.edits?.live ?? [])
      if (!this.suspended.has(d.date)) this.suspended.set(d.date, { name: d.reason, major: false })
    for (const d of opts.edits?.addSuspensions ?? [])
      if (!this.suspended.has(d)) this.suspended.set(d, { name: 'Suspended', major: false })
    for (const d of opts.edits?.removeSuspensions ?? []) this.suspended.delete(d)
    for (const y of data.schoolYears) for (const d of y.closed) this.schoolClosed.add(d)
    this.schoolYears = data.schoolYears
    this.schoolHolidays = opts.schoolHolidays
    this.coveredThrough =
      data.asp
        .map((d) => d.date)
        .sort()
        .at(-1) ?? ''
  }

  /** Street cleaning is off: Sundays and every listed suspension day. */
  isAspSuspended(day: NyDay): boolean {
    return day.weekday === 0 || this.suspended.has(day.key)
  }

  /** Major legal holiday: meters and every rule not in force seven days a week are off. */
  isMajorHoliday(day: NyDay): boolean {
    return !!this.suspended.get(day.key)?.major
  }

  holidayName(day: NyDay): string | null {
    return this.suspended.get(day.key)?.name ?? null
  }

  /** Whether SCHOOL DAYS rules apply. Outside a known school year, summer counts as no school. */
  isSchoolDay(day: NyDay): boolean {
    if (day.weekday === 0 || day.weekday === 6) return false
    if (!this.schoolHolidays) return true
    if (this.schoolClosed.has(day.key)) return false
    if (this.schoolYears.some((y) => day.key >= y.first && day.key <= y.last)) return true
    // Outside every known school year: July and August are summer; otherwise assume school is in session.
    return day.month !== 7 && day.month !== 8 && !this.betweenKnownYears(day.key)
  }

  /** True in the gap after one known school year ends and before the next known one starts. */
  private betweenKnownYears(key: string): boolean {
    return this.schoolYears.some((y) => y.last < key) && this.schoolYears.some((y) => y.first > key)
  }
}
