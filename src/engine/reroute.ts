import { haversineMeters, type LngLat } from './geo.ts'
import { locateOnLine } from './line.ts'
import { DRIVING_MPS, type Fix } from './parkGuess.ts'

/** Within this of the line counts as on the route (GPS on a narrow street drifts 10–20 m). */
export const ON_ROUTE_M = 40
/**
 * Before you've joined the route, farther than this from it while driving is off it. Wider than ON_ROUTE_M: a parked
 * car usually starts a little way from the first leg.
 */
export const OFF_BEFORE_JOIN_M = 60
/** Measure speed over at least this long, so a GPS jump standing still doesn't read as driving. */
const SPEED_WINDOW_MS = 3000
/** Fixes older than this don't count toward the speed now. */
const TRACK_MS = 12_000

export type RouteHit = { alongM: number; offM: number }

/**
 * Where you are on the route: the current leg first (a drive can pass the same street twice, and the leg you're on is
 * the likely one), then anywhere ahead of it, so driving ahead to a later block counts as progress.
 */
export function locateOnRoute(line: LngLat[], p: LngLat, legFromM: number, legToM: number): RouteHit | null {
  const leg = locateOnLine(line, p, legFromM - 50, legToM + 30)
  if (leg && leg.offM < ON_ROUTE_M) return leg
  const ahead = locateOnLine(line, p, legToM)
  if (ahead && ahead.offM < ON_ROUTE_M) return ahead
  if (!leg) return ahead
  if (!ahead) return leg
  return ahead.offM < leg.offM ? ahead : leg
}

/**
 * Off the route, and worth planning again from here. Once you've been on it, leaving it counts. Before that you might
 * still be walking to the car, so it counts only while moving at driving speed: then the phone is the car, and the
 * route (planned from where the car was parked, say) isn't anywhere near it.
 */
export function isOffRoute(hit: RouteHit | null, s: { joined: boolean; driving: boolean }): boolean {
  const offM = hit?.offM ?? Infinity
  if (s.joined) return offM >= ON_ROUTE_M
  return s.driving && offM > OFF_BEFORE_JOIN_M
}

/** Recent fixes, newest last: add one and drop the ones too old to count. */
export function addFix(track: Fix[], fix: Fix): Fix[] {
  return [...track.filter((f) => fix.t - f.t <= TRACK_MS && f.t < fix.t), fix]
}

/**
 * Moving at driving speed: the phone's own speed says so, or the distance covered over the last few seconds does.
 * Distance over a single second isn't enough: a GPS fix can jump 10 m standing still.
 */
export function isDrivingSpeed(track: Fix[]): boolean {
  const last = track.at(-1)
  if (!last) return false
  if (last.speed != null && last.speed > DRIVING_MPS) return true
  const from = [...track].reverse().find((f) => last.t - f.t >= SPEED_WINDOW_MS)
  if (!from) return false
  return haversineMeters(from.at, last.at) / ((last.t - from.t) / 1000) > DRIVING_MPS
}
