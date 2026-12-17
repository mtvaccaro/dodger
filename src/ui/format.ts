const TZ = 'America/New_York'
const DAY_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
})
const DATE_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })

/** "Thu 11:30 AM" within a week, otherwise "Thu, Jan 7, 11:30 AM". */
export function fmtWhen(d: Date | null, now = new Date()): string {
  if (!d) return 'no ticket for 45+ days'
  return d.getTime() - now.getTime() < 6.5 * 86400_000 ? DAY_TIME.format(d) : DATE_TIME.format(d)
}

export const fmtTime = (d: Date) => TIME.format(d)

export function fmtRunway(hours: number): string {
  if (!isFinite(hours)) return '45+ days'
  if (hours < 48) return `${Math.round(hours)} h`
  return `${Math.floor(hours / 24)} d ${Math.round(hours % 24)} h`
}

export const fmtWalk = (minutes: number) => `${Math.max(1, Math.round(minutes))} min walk`
