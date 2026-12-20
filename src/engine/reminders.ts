import { nyDay, nyInstant } from './time.ts'
import type { RuleKind } from './types.ts'

export type ReminderKind = 'nightBefore' | 'soon' | 'now'
export type Reminder = { kind: ReminderKind; at: Date; title: string; body: string; url?: string }

/** What the reminders say about the spot. */
export type ReminderSpot = {
  /** "President Street" */
  street: string
  /** What makes the car ticketable at the deadline. */
  kind: RuleKind | null
  /** When the sweep that sets the deadline ends, for "swept 9:00–10:30 AM". */
  sweepEnd?: Date | null
}

const TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })

/** "9:00–10:30 AM", or "11:30 AM–1:00 PM" across noon. */
export function fmtRange(a: Date, b: Date) {
  const [x, y] = [TIME.format(a), TIME.format(b)]
  return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -3)}–${y}` : `${x}–${y}`
}

/** NYC's street-cleaning fine (NYC Department of Finance), the same everywhere in the city. */
export const CLEANING_FINE = 65

/**
 * The three-stage sequence for a move deadline: 8 PM the night before, 45 minutes before (with the pre-baked
 * route), and 10 minutes before. Stages already in the past at `now` are dropped.
 */
export function reminderSchedule(deadline: Date, spot: ReminderSpot, routeUrl: string, now = new Date()): Reminder[] {
  const eve = nyDay(deadline, -1)
  const time = TIME.format(deadline)
  const sweep = spot.kind === 'cleaning'
  const all: Reminder[] = [
    {
      kind: 'nightBefore',
      at: nyInstant(eve.year, eve.month, eve.day, 20 * 60),
      title: `Move your car by ${time} tomorrow`,
      body:
        sweep && spot.sweepEnd
          ? `${spot.street} gets swept ${fmtRange(deadline, spot.sweepEnd)}.`
          : `${spot.street} turns ticketable at ${time}.`,
    },
    {
      kind: 'soon',
      at: new Date(deadline.getTime() - 45 * 60_000),
      title: sweep ? 'Sweeper in 45 minutes' : '45 minutes to move',
      body: 'Your route is ready. Tap to drive.',
      url: routeUrl,
    },
    {
      kind: 'now',
      at: new Date(deadline.getTime() - 10 * 60_000),
      title: '10 minutes left',
      body: sweep
        ? `Move now and skip the $${CLEANING_FINE} ticket.`
        : `Move now. ${spot.street} is ticketable at ${time}.`,
      url: routeUrl,
    },
  ]
  // The night-before reminder only makes sense if it comes before the 45-minute one.
  return all.filter(
    (r) => r.at > now && (r.kind !== 'nightBefore' || r.at.getTime() < deadline.getTime() - 45 * 60_000),
  )
}
