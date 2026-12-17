import type { ZoneLimits } from './zones.ts'

/**
 * A score for a parking spot, out of 100 (shown out of 10):
 * - Runway, 50: how long it stays legal, against the best available (capped at 5 days, which earns full marks).
 * - Walk, 30: full marks only on or next to your block (90 seconds), sliding to 80% at the Green limit, 50% at the
 *   Yellow limit and 25% at the Red limit. A 10 means a long stay right by your door.
 * - Curb, 20: half off when only part of the curb is usable.
 */
export type GradeInput = {
  runwayHours: number
  /** The best runway on offer at the time (from the route), so a slow week still has A spots. */
  bestRunwayHours: number
  walkMinutes: number
  zones: ZoneLimits
  partialCurb?: boolean
}

export const FULL_RUNWAY_HOURS = 5 * 24

export function gradeScore(g: GradeInput): number {
  const best = Math.min(FULL_RUNWAY_HOURS, Math.max(1, g.bestRunwayHours))
  const runway = Math.min(1, Math.max(0, g.runwayHours) / best)
  const walk = walkScore(g.walkMinutes, g.zones)
  const curb = g.partialCurb ? 0.5 : 1
  return Math.round(50 * runway + 30 * walk + 20 * curb)
}

/** Walk minutes that still count as your own block. */
const DOORSTEP_MIN = 1.5

function walkScore(m: number, z: ZoneLimits): number {
  const slide = (from: number, to: number, a: number, b: number) =>
    a - (a - b) * ((m - from) / Math.max(0.5, to - from))
  if (m <= DOORSTEP_MIN) return 1
  if (m <= z.green) return slide(DOORSTEP_MIN, z.green, 1, 0.8)
  if (m <= z.yellow) return slide(z.green, z.yellow, 0.8, 0.5)
  if (m <= z.red) return slide(z.yellow, z.red, 0.5, 0.25)
  return 0.15
}

/** The score out of 10 with one decimal, e.g. 88 → "8.8". */
export const fmtScore = (score: number) => (Math.round(score) / 10).toFixed(1)

/** Whole-number band used for colors and "dropping off" notes: 9 for 9.0–10, …, 5 for anything under 6. */
export const band = (score: number) => Math.max(5, Math.min(9, Math.floor(score / 10)))
