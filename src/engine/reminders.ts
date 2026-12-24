import type { SkippedSweep } from './runway.ts'
import { nyDay, nyInstant } from './time.ts'
import type { RuleKind } from './types.ts'

/**
 * `trip` (trip mode, DODGER-260) has no reminder choice of its own: it goes whenever reminders do. `best` (the best
 * time to move, DODGER-259) goes with the night-before choice.
 */
export type ReminderKind = 'nightBefore' | 'soon' | 'now' | 'trip' | 'best'
export type TripReminder = Reminder & { kind: 'trip' }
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
 * The three-stage sequence for a move deadline: 8 PM the night before, 45 minutes before (with the pre-baked route),
 * and 10 minutes before. Given the best time to move, one more at the start of that window; the deadline reminders
 * stay as the backstop. Stages already in the past at `now` are dropped. Without a window the list is exactly the
 * three stages, so a spot's push version doesn't change.
 */
export function reminderSchedule(
  deadline: Date,
  spot: ReminderSpot,
  routeUrl: string,
  now = new Date(),
  /** The best time to move (bestTime.ts): an extra reminder at its start. */
  best?: { start: Date; end: Date; goodUntil: Date | null } | null,
): Reminder[] {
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
  // The night-before and best-time reminders only make sense if they come before the 45-minute one.
  const early = (r: Reminder) => r.kind !== 'nightBefore' && r.kind !== 'best'
  const out = all.filter((r) => r.at > now && (early(r) || r.at.getTime() < deadline.getTime() - 45 * 60_000))
  if (best && best.start > now && best.start.getTime() < deadline.getTime() - 45 * 60_000) {
    const at = best.start
    const until = best.goodUntil ? `until ${fmtUntil(best.goodUntil, at)}` : 'for 45+ days'
    out.push({
      kind: 'best',
      at,
      title: 'Best time to move is now',
      body: `Blocks near home just got swept and are good ${until}. Your car has to move by ${fmtUntil(deadline, at)}.`,
    })
    out.sort((a, b) => a.at.getTime() - b.at.getTime())
  }
  return out
}

/** The good-news push for a sweep that was called off: no `kinds` choice turns it off, it goes with push. */
export type SkipReminder = Omit<Reminder, 'kind'> & { kind: 'skip' }

const DAY_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' })
const DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })

/** "Tue 9:00 AM" within the week, "Fri, Jan 8, 9:00 AM" further out. */
export function fmtUntil(deadline: Date, from: Date) {
  const day = DAY_TIME.format(deadline)
  const time = TIME.format(deadline)
  return deadline.getTime() - from.getTime() < 6 * 86_400_000 ? `${day} ${time}` : `${day}, ${DATE.format(deadline)}, ${time}`
}

/**
 * 7 PM the evening before each sweep that was called off before the deadline: the car can stay. Only sweeps the
 * curb's own schedule would have had (from `sweepOutlook`), so a holiday on a day this curb isn't swept sends
 * nothing. One per day, and none already in the past at `now`.
 */
export function skipReminders(
  skipped: SkippedSweep[],
  deadline: Date,
  street: string,
  now = new Date(),
): SkipReminder[] {
  const out: SkipReminder[] = []
  const days = new Set<string>()
  for (const s of skipped) {
    if (s.start >= deadline) continue
    const d = nyDay(s.start, 0)
    if (days.has(d.key)) continue
    days.add(d.key)
    const eve = nyDay(s.start, -1)
    const at = nyInstant(eve.year, eve.month, eve.day, 19 * 60)
    if (at <= now) continue
    const stay = `Your car on ${street} can stay until ${fmtUntil(deadline, at)}.`
    out.push({
      kind: 'skip',
      at,
      title: 'No sweeping tomorrow',
      body: s.reason === 'Suspended' ? stay : `Alternate side parking is suspended for ${s.reason}. ${stay}`,
    })
  }
  return out
}

const noon = (d: { year: number; month: number; day: number }) => nyInstant(d.year, d.month, d.day, 12 * 60)
const DAY_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

/**
 * The trip push (DODGER-260). When the spot runs out while you're away, 7 PM two evenings before you leave (or the
 * evening before, if that's passed): time to find a spot that lasts. When it lasts the trip, 9 AM the day you're
 * back: when it runs out. Nothing when the spot runs out before you leave: the move reminders cover that.
 */
export function tripReminder(
  span: { leave: Date; back: Date },
  deadline: Date | null,
  street: string,
  now = new Date(),
): TripReminder | null {
  if (deadline && deadline < span.leave) return null
  if (!deadline || deadline >= span.back) {
    if (!deadline) return null
    const day = nyDay(span.back, -1)
    const at = nyInstant(day.year, day.month, day.day, 9 * 60)
    if (at <= now || at >= deadline) return null
    return {
      kind: 'trip',
      at,
      title: `Your car is good until ${fmtUntil(deadline, at)}`,
      body: `It’s on ${street}. Dodger reminds you before the move.`,
    }
  }
  for (const back of [2, 1]) {
    const day = nyDay(span.leave, -back)
    const at = nyInstant(day.year, day.month, day.day, 19 * 60)
    if (at <= now) continue
    return {
      kind: 'trip',
      at,
      title: 'Your spot runs out while you’re away',
      body: `${street} is ticketable from ${fmtUntil(deadline, at)}. Find a spot that lasts through ${DAY_DATE.format(noon(nyDay(span.back, -1)))} before you go.`,
    }
  }
  return null
}
