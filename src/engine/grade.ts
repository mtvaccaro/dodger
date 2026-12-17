import type { ZoneLimits } from './zones.ts'

/**
 * A score for a parking spot, out of 100 (shown out of 10):
 * - Runway, 50: how long it stays legal, against the best available (capped at 5 days, which earns full marks).
 * - Walk, 30: full marks inside the Green zone, sliding to 60% at the Yellow limit and 30% at the Red limit.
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

function walkScore(m: number, z: ZoneLimits): number {
  if (m <= z.green) return 1
  if (m <= z.yellow) return 1 - 0.4 * ((m - z.green) / Math.max(1, z.yellow - z.green))
  if (m <= z.red) return 0.6 - 0.3 * ((m - z.yellow) / Math.max(1, z.red - z.yellow))
  return 0.2
}

/** The score out of 10 with one decimal, e.g. 88 → "8.8". */
export const fmtScore = (score: number) => (Math.round(score) / 10).toFixed(1)

/** Whole-number band used for colors and "dropping off" notes: 9 for 9.0–10, …, 5 for anything under 6. */
export const band = (score: number) => Math.max(5, Math.min(9, Math.floor(score / 10)))
