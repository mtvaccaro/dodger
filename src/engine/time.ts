/** America/New_York wall-clock helpers with no dependencies. All engine times go through these. */
export const TZ = 'America/New_York'

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
})
const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

export type NyParts = { year: number; month: number; day: number; weekday: number; minutes: number; seconds: number }

export function nyParts(at: Date): NyParts {
  const p: Record<string, string> = {}
  for (const { type, value } of fmt.formatToParts(at)) p[type] = value
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    weekday: WEEKDAY[p.weekday],
    minutes: Number(p.hour) * 60 + Number(p.minute),
    seconds: Number(p.second),
  }
}

/** The instant when New York wall-clock reads y-m-d plus `minutes` past midnight (minutes may exceed 1440). */
export function nyInstant(year: number, month: number, day: number, minutes = 0): Date {
  const wall = Date.UTC(year, month - 1, day, 0, minutes)
  let guess = wall + 5 * 3600_000 // EST
  for (let i = 0; i < 3; i++) {
    const p = nyParts(new Date(guess))
    const seen = Date.UTC(p.year, p.month - 1, p.day, 0, p.minutes, p.seconds)
    const diff = wall - seen
    if (diff === 0) break
    guess += diff
  }
  return new Date(guess)
}

/** "YYYY-MM-DD" for a New York calendar day. */
export function dayKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export type NyDay = { year: number; month: number; day: number; weekday: number; key: string }

/** The New York calendar day `offset` days after the day containing `at`. */
export function nyDay(at: Date, offset = 0): NyDay {
  const p = nyParts(at)
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + offset))
  const year = d.getUTCFullYear()
  const month = d.getUTCMonth() + 1
  const day = d.getUTCDate()
  return { year, month, day, weekday: d.getUTCDay(), key: dayKey(year, month, day) }
}
