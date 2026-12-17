import { nyDay, nyInstant } from './time.ts'

export type ReminderKind = 'nightBefore' | 'soon' | 'now'
export type Reminder = { kind: ReminderKind; at: Date; title: string; body: string; url?: string }

const WHEN = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

/**
 * The three-stage sequence for a move deadline: 8 PM the night before, 45 minutes before (with the pre-baked
 * route), and 10 minutes before. Stages already in the past at `now` are dropped.
 */
export function reminderSchedule(deadline: Date, place: string, routeUrl: string, now = new Date()): Reminder[] {
  const eve = nyDay(deadline, -1)
  const when = WHEN.format(deadline)
  const all: Reminder[] = [
    {
      kind: 'nightBefore',
      at: nyInstant(eve.year, eve.month, eve.day, 20 * 60),
      title: `Move the car tomorrow by ${when}`,
      body: `${place}. Check @NYCASP for a snow suspension before you move.`,
    },
    {
      kind: 'soon',
      at: new Date(deadline.getTime() - 45 * 60_000),
      title: 'Move the car in 45 minutes',
      body: `${place}. Your sweep route is ready.`,
      url: routeUrl,
    },
    {
      kind: 'now',
      at: new Date(deadline.getTime() - 10 * 60_000),
      title: 'Move now',
      body: `${place}: ticketable at ${when}.`,
      url: routeUrl,
    },
  ]
  // The night-before reminder only makes sense if it comes before the 45-minute one.
  return all.filter(
    (r) => r.at > now && (r.kind !== 'nightBefore' || r.at.getTime() < deadline.getTime() - 45 * 60_000),
  )
}
