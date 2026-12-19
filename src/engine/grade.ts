import type { ZoneLimits } from './zones.ts'

/**
 * A score for a parking spot, out of 100 (shown out of 10):
 * - Runway, 40: how long it stays legal, against the best available (capped at 5 days, which earns full marks).
 * - Walk, 45: full marks only on or next to your block (90 seconds), sliding to 75% at the Green limit, 40% at the
 *   Yellow limit and 15% at the Red limit. A 10 means a long stay right by your door; with the default zones a
 *   5-minute walk is about 8.9, 9 minutes 7.3, 12 minutes 6.6.
 * - Curb, 15: half off when only part of the curb is usable.
 * A metered curb loses METER_PENALTY on top: it costs money and suits only a short stop, so a free curb at a
 * similar walk scores higher.
 */
export type GradeInput = {
  runwayHours: number
  /** The best runway on offer at the time (from the route), so a slow week still has A spots. */
  bestRunwayHours: number
  walkMinutes: number
  zones: ZoneLimits
  partialCurb?: boolean
  metered?: boolean
}

export const METER_PENALTY = 15

export const FULL_RUNWAY_HOURS = 5 * 24

export function gradeScore(g: GradeInput): number {
  const best = Math.min(FULL_RUNWAY_HOURS, Math.max(1, g.bestRunwayHours))
  const runway = Math.min(1, Math.max(0, g.runwayHours) / best)
  const walk = walkScore(g.walkMinutes, g.zones)
  const curb = g.partialCurb ? 0.5 : 1
  return Math.max(0, Math.round(40 * runway + 45 * walk + 15 * curb - (g.metered ? METER_PENALTY : 0)))
}

/** Walk minutes that still count as your own block. */
const DOORSTEP_MIN = 1.5

function walkScore(m: number, z: ZoneLimits): number {
  const slide = (from: number, to: number, a: number, b: number) =>
    a - (a - b) * ((m - from) / Math.max(0.5, to - from))
  if (m <= DOORSTEP_MIN) return 1
  if (m <= z.green) return slide(DOORSTEP_MIN, z.green, 1, 0.75)
  if (m <= z.yellow) return slide(z.green, z.yellow, 0.75, 0.4)
  if (m <= z.red) return slide(z.yellow, z.red, 0.4, 0.15)
  return 0.05
}

/** The score out of 10 with one decimal, e.g. 88 → "8.8". */
export const fmtScore = (score: number) => (Math.round(score) / 10).toFixed(1)

/** Whole-number band used for colors and "dropping off" notes: 9 for 9.0–10, …, 5 for anything under 6. */
export const band = (score: number) => Math.max(5, Math.min(9, Math.floor(score / 10)))
