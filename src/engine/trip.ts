import { movableFaces, wholeBlockRules } from './bestTime.ts'
import type { Calendar } from './calendar.ts'
import { nextTicketable } from './runway.ts'
import { nyDay, nyInstant } from './time.ts'
import type { BlockFace } from './types.ts'
import type { WalkInfo } from './zones.ts'

/**
 * Trip mode (DODGER-260): away from one day to another, the car has to stay legal the whole time. Trips are when
 * people get the big tickets and tows.
 */

/** New York days, "YYYY-MM-DD": the day you leave and the day you're back. */
export type Trip = { from: string; until: string }

/** When the car would be parked for the trip: 5 PM the day before you leave, or now if that's passed. */
export const PARK_BEFORE_MIN = 17 * 60

const parseDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return { y, m, d }
}

/**
 * The stretch the car has to stay legal: from when it's parked for the trip to the end of the day you're back (a
 * sweep the morning you get home still tickets the car).
 */
export function tripSpan(trip: Trip, now: Date): { parkAt: Date; leave: Date; back: Date } {
  const f = parseDay(trip.from)
  const u = parseDay(trip.until)
  const leave = nyInstant(f.y, f.m, f.d, 0)
  const eve = nyDay(leave, -1)
  const parkAt = new Date(Math.max(now.getTime(), nyInstant(eve.year, eve.month, eve.day, PARK_BEFORE_MIN).getTime()))
  return { parkAt, leave, back: nyInstant(u.y, u.m, u.d, 24 * 60) }
}

/** Whether a trip is usable: dates in order, and not over. */
export function tripValid(trip: Trip | null | undefined, now: Date): trip is Trip {
  if (!trip || !/^\d{4}-\d{2}-\d{2}$/.test(trip.from) || !/^\d{4}-\d{2}-\d{2}$/.test(trip.until)) return false
  return trip.from <= trip.until && tripSpan(trip, now).back > now
}

/** A car whose move time is null (nothing within 45 days) or after the trip is good for all of it. */
export const carCoversTrip = (deadline: Date | null, back: Date) => !deadline || deadline >= back

export type TripOutlook = {
  /** Block sides in the walk that stay legal from `parkAt` through `back`, longest first. */
  faces: string[]
  /** The longest any block in the walk stays legal from `parkAt`; null = past the 45-day horizon. Absent: no blocks. */
  longest?: Date | null
}

/** Which blocks within the walk of home stay legal for the whole trip, counting suspensions and long-stay sides. */
export function tripOutlook(input: {
  faces: BlockFace[]
  walk: Map<string, WalkInfo>
  cal: Calendar
  parkAt: Date
  back: Date
  carCurbM: number
  includeRed: boolean
}): TripOutlook {
  const until = movableFaces(input.faces, input.walk, input.carCurbM, input.includeRed).map((f) => ({
    id: f.id,
    t: nextTicketable(wholeBlockRules(f.rules), input.parkAt, input.cal)?.at.getTime() ?? Infinity,
  }))
  until.sort((a, b) => b.t - a.t)
  const faces = until.filter((u) => u.t >= input.back.getTime()).map((u) => u.id)
  if (!until.length) return { faces }
  return { faces, longest: Number.isFinite(until[0].t) ? new Date(until[0].t) : null }
}
