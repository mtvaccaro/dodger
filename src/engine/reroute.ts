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
/** Driving has to last this long before it counts: a GPS jump or two standing still doesn't. */
const SUSTAIN_MS = 6000
/**
 * Without the phone's own speed, the net distance covered over SUSTAIN_MS has to be at least this, after taking off
 * each fix's accuracy. GPS jitter standing still stays within a circle (10–20 m jumps around one spot), so however
 * many jumps there are, it never gets far from where it started.
 */
const MIN_NET_M = 40
/** Fixes older than this don't count toward the speed now. */
const TRACK_MS = 20_000

export type RouteHit = { alongM: number; offM: number }

/** Off the route this long before planning a new one. */
export const REROUTE_AFTER_MS = 4000
/** After failed reroutes, the longest wait before trying again. */
const REROUTE_MAX_WAIT_MS = 30_000

/** How long to wait before the next reroute, after `failures` failed in a row: 4 s, then 4, 8, 16, and 30 s at most. */
export function rerouteWaitMs(failures: number): number {
  return failures ? Math.min(REROUTE_AFTER_MS * 2 ** (failures - 1), REROUTE_MAX_WAIT_MS) : REROUTE_AFTER_MS
}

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

/** A GPS fix with how sure the phone is of it, in meters (`coords.accuracy`). */
export type TrackFix = Fix & { acc?: number | null }

/** Recent fixes, newest last: add one and drop the ones too old to count. */
export function addFix(track: TrackFix[], fix: TrackFix): TrackFix[] {
  return [...track.filter((f) => fix.t - f.t <= TRACK_MS && f.t < fix.t), fix]
}

/**
 * Moving at driving speed, and for long enough that it isn't GPS noise. Walking pace never counts.
 * - When the phone reports its speed (most do, from the satellites' Doppler shift), that decides: every fix for at
 *   least SUSTAIN_MS says faster than DRIVING_MPS, and the ground covered agrees. A phone that says 0 isn't driving,
 *   whatever its position does.
 * - Without it, the net distance covered (start to end, not the sum of jumps), less both fixes' accuracy, has to be
 *   faster than DRIVING_MPS and at least MIN_NET_M, gained steadily: every quarter of the time moves on (steadyBetween).
 */
export function isDrivingSpeed(track: TrackFix[]): boolean {
  const last = track.at(-1)
  if (!last) return false
  const away = (from: TrackFix) => haversineMeters(from.at, last.at) - (from.acc ?? 0) - (last.acc ?? 0)
  if (last.speed != null && last.speed >= 0) {
    // The unbroken run of fixes, up to now, that all say faster than DRIVING_MPS.
    let i = track.length - 1
    while (i > 0 && track[i - 1].speed != null && track[i - 1].speed! > DRIVING_MPS) i--
    const from = track[i]
    if (last.speed <= DRIVING_MPS || last.t - from.t < SUSTAIN_MS) return false
    // The speed has to agree with the ground actually covered, or it's as noisy as the position.
    const net = away(from)
    return net >= MIN_NET_M && net / ((last.t - from.t) / 1000) > DRIVING_MPS / 2
  }
  // Any stretch from SUSTAIN_MS back to the oldest fix kept, newest first: slow driving gets the longer stretch it
  // needs, and pulling away from a light counts without waiting for the stop to age out.
  for (let i = track.length - 1; i >= 0; i--) {
    const from = track[i]
    if (last.t - from.t < SUSTAIN_MS) continue
    if (steadyBetween(track.slice(i), away(from))) return true
  }
  return false
}

/**
 * Moving steadily from the first fix to the last: at least MIN_NET_M and faster than DRIVING_MPS, net of accuracy, and
 * getting farther from the start in every quarter of the time. A position that jumps once and stays put covers it all in one quarter;
 * jitter around one spot never gets MIN_NET_M from where it started.
 */
function steadyBetween(fixes: TrackFix[], net: number): boolean {
  const from = fixes[0]
  const last = fixes.at(-1)!
  const dt = (last.t - from.t) / 1000
  if (net < MIN_NET_M || net / dt <= DRIVING_MPS) return false
  const at = (t: number) => fixes.reduce((best, f) => (Math.abs(f.t - t) < Math.abs(best.t - t) ? f : best))
  const total = haversineMeters(from.at, last.at)
  let gone = 0
  for (let q = 1; q <= 4; q++) {
    const f = q === 4 ? last : at(from.t + ((last.t - from.t) * q) / 4)
    const d = haversineMeters(from.at, f.at)
    // Each quarter adds at least a tenth of the way.
    if (d - gone < total * 0.1) return false
    gone = d
  }
  return true
}
