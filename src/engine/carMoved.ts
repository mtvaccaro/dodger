import { haversineMeters, type LngLat } from './geo.ts'
import { DRIVING_MPS, forgottenSpot, speedOf, type Fix, type OpenDrive } from './parkGuess.ts'

/**
 * Noticing that the car moved while Dodger was closed, so the old spot's move time and reminders don't carry on
 * for a car that's gone. A web app sees nothing in the background, so this looks at what it can when it opens: a
 * drive started from the car and never finished, a move time that passed while the app was closed, or the phone
 * driving somewhere far from the car. It only ever asks; the driver decides.
 *
 * Being far from the car isn't enough on its own: at work, at home or out for the day, the phone is far from a car
 * that hasn't moved. Far only counts when the phone is also moving at driving speed.
 */

export type MovedReason = 'drive' | 'late' | 'driving'

/** Farther than this from the car, at driving speed: probably in it, driving. */
export const FAR_M = 250
/** A "No, it's still there" to a driving ask holds this long: the phone can be in a taxi or a friend's car. */
export const DRIVING_QUIET_MS = 12 * 3600_000

export type MovedCar = { id: string; at: LngLat; parkedAt: number; deadline: number | null }

/** The driver said the car is still there: don't ask that again for this car (and, for a move time, that one). */
export type MovedDismissal = { carId: string; reason: MovedReason; at: number; deadline: number | null }

export type MovedInput = {
  car: MovedCar
  now: number
  /** When the app was last on screen before this open; null when it doesn't know (first run of this version). */
  lastSeen: number | null
  /** The unfinished drive as it was when the app opened, before anything cleared it. */
  openDrive: OpenDrive | null
  /** The phone driving far from the car, from drivingAway; false without location or a fix. */
  driving: boolean
  dismissed: MovedDismissal[]
}

/** Whether a dismissal still covers this reason for this car. */
function quiet(d: MovedDismissal[], car: MovedCar, reason: MovedReason, now: number): boolean {
  return d.some(
    (x) =>
      x.carId === car.id &&
      x.reason === reason &&
      (reason === 'driving' ? now - x.at < DRIVING_QUIET_MS : reason === 'late' ? x.deadline === car.deadline : true),
  )
}

/**
 * Whether to ask "Did you move the car?", and why; null to say nothing. Strongest sign first:
 * - `drive`: a drive started from this car never ended in Save spot, and there's no spot to ask about instead (the
 *   "Did you park on X?" ask covers that one).
 * - `driving`: the phone is far from the car at driving speed.
 * - `late`: the move time passed while the app was closed (on a spot saved before it closed).
 */
export function carMovedAsk(i: MovedInput): MovedReason | null {
  const { car, now, dismissed } = i
  const d = i.openDrive
  if (
    d &&
    d.carId === car.id &&
    d.startedAt >= car.parkedAt &&
    !forgottenSpot(d, car.id, now) &&
    !quiet(dismissed, car, 'drive', now)
  )
    return 'drive'
  if (i.driving && !quiet(dismissed, car, 'driving', now)) return 'driving'
  if (
    car.deadline != null &&
    car.deadline <= now &&
    i.lastSeen != null &&
    car.parkedAt <= i.lastSeen &&
    i.lastSeen < car.deadline &&
    !quiet(dismissed, car, 'late', now)
  )
    return 'late'
  return null
}

/**
 * The phone looks like it's driving away from the car: the latest fix is far from it, and the phone is moving at
 * driving speed (its own speed, or distance over time between fixes a few seconds apart).
 */
export function drivingAway(car: LngLat, fixes: Fix[]): boolean {
  const last = fixes[fixes.length - 1]
  if (!last || haversineMeters(car, last.at) < FAR_M) return false
  return fixes.some((f, i) => {
    const s = speedOf(f, fixes[i - 1] ?? null)
    return s != null && s > DRIVING_MPS
  })
}

/** Keep only dismissals that can still matter: this car's. */
export const pruneDismissals = (d: MovedDismissal[], carId: string) => d.filter((x) => x.carId === carId)
