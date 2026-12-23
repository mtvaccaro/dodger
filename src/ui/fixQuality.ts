/**
 * How good a GPS reading has to be before Dodger puts the car where the phone is (DODGER-218).
 *
 * Save where I parked trusts the fix to pick the block, so it takes only a reading made just now and good to about
 * half a short block. Anything older or rougher is dropped and the sheet asks for a tap instead: a wrong block saved
 * without a second look is worse than one tap. Pure, so it can be tested without a browser.
 */
export const PARK_FIX = {
  /** The browser may hand back a cached reading this old, no older (`maximumAge`). */
  maxAgeMs: 5_000,
  /** The reading's own error radius, in meters. */
  maxAccuracyM: 50,
  /** How long to wait for a reading that good before asking for a tap. */
  timeoutMs: 10_000,
} as const

/** Whether a reading's error radius (meters, from `coords.accuracy`) is small enough to place the car. */
export function preciseEnough(accuracy: number | null | undefined, maxM: number = PARK_FIX.maxAccuracyM): boolean {
  return typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= maxM
}
