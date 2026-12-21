import { haversineMeters, type LngLat } from './geo.ts'
import { nearestFace, segmentDistanceM } from './snap.ts'
import type { BlockFace, Dataset } from './types.ts'

/**
 * Noticing that a drive ended in a parked car, for drivers who park and walk off without tapping Save spot.
 *
 * A web app only sees GPS while it's on screen, so this works from the fixes it gets: driving, then staying put for a
 * while, or driving, stopping and then moving off at walking pace (the driver got out). It never decides the side of
 * the street: GPS can't tell, so the driver confirms the block and picks the side.
 */

/** One GPS fix. `speed` in m/s when the phone reports it; otherwise it's worked out from the fix before. */
export type Fix = { at: LngLat; t: number; speed?: number | null }

/** Faster than this is driving (about 9 mph). */
export const DRIVING_MPS = 4
/** Walking: moving, but no faster than a brisk walk. */
const WALK_MAX_MPS = 2.5
/** Within this of where the car stopped counts as still there (GPS drifts a little standing still). */
const STILL_RADIUS_M = 20
/** Stopped this long after driving: parked. Long enough to sit out a red light. */
export const STILL_MS = 90_000
/** Stopped at least this long, then walked away from that spot: parked, sooner than waiting out STILL_MS. */
const WALK_OFF_AFTER_MS = 10_000
/** Walked this far from where the car stopped: the driver has left it. */
const WALK_OFF_M = 40
/** Fixes further apart than this don't give a speed: the app was in the background between them. */
const MAX_GAP_MS = 30_000

export type ParkWatch = {
  /** Has driven since the watch started, or since the last guess was dismissed. */
  drove: boolean
  prev: Fix | null
  /** Where the car stopped and since when. */
  still: { at: LngLat; since: number } | null
}

export type ParkSignal = { at: LngLat; since: number; why: 'still' | 'walked' }

export const newParkWatch = (): ParkWatch => ({ drove: false, prev: null, still: null })

/** The fix's speed: the phone's own, or distance over time from the fix before. Null when there's no telling. */
export function speedOf(fix: Fix, prev: Fix | null): number | null {
  if (fix.speed != null && fix.speed >= 0) return fix.speed
  if (!prev) return null
  const dt = fix.t - prev.t
  if (dt <= 0 || dt > MAX_GAP_MS) return null
  return haversineMeters(prev.at, fix.at) / (dt / 1000)
}

/**
 * Feed one fix in; get the watch's next state, and a signal when the car looks parked. Pure: the caller keeps the
 * state. After a signal the watch waits for more driving before it signals again.
 */
export function watchPark(w: ParkWatch, fix: Fix): { watch: ParkWatch; park: ParkSignal | null } {
  const speed = speedOf(fix, w.prev)
  if (speed != null && speed > DRIVING_MPS) return { watch: { drove: true, prev: fix, still: null }, park: null }
  const still = w.still
  if (!still) return { watch: { ...w, prev: fix, still: { at: fix.at, since: fix.t } }, park: null }
  const away = haversineMeters(still.at, fix.at)
  if (away > STILL_RADIUS_M) {
    // Moving off at a walk from where the car stopped: keep the stop in mind until it's clearly the driver walking
    // away from the car, not a car creeping forward in traffic.
    const walking = w.drove && speed != null && speed <= WALK_MAX_MPS && fix.t - still.since >= WALK_OFF_AFTER_MS
    if (walking && away >= WALK_OFF_M)
      return { watch: { drove: false, prev: fix, still: null }, park: { at: still.at, since: still.since, why: 'walked' } }
    if (walking) return { watch: { ...w, prev: fix }, park: null }
    return { watch: { ...w, prev: fix, still: { at: fix.at, since: fix.t } }, park: null }
  }
  if (w.drove && fix.t - still.since >= STILL_MS)
    return { watch: { drove: false, prev: fix, still: null }, park: { at: still.at, since: still.since, why: 'still' } }
  return { watch: { ...w, prev: fix }, park: null }
}

/** Route blocks within this of the spot win over the nearest block, by up to PREFER_SLACK_M. */
const PREFER_WITHIN_M = 35
const PREFER_SLACK_M = 15

/**
 * The block the car is most likely on. A block the drive sent you to wins over one a few meters nearer: GPS wanders
 * by a car's length or two, and those are the blocks you were looking at. Null when no block is close.
 */
export function guessFace(ds: Dataset, at: LngLat, prefer: Iterable<string> = []): BlockFace | null {
  const hit = nearestFace(ds, at, 50)
  const byId = new Map(ds.blockFaces.map((f) => [f.id, f]))
  let best: { face: BlockFace; d: number } | null = null
  for (const id of prefer) {
    const face = byId.get(id)
    if (!face) continue
    const d = segmentDistanceM(ds, face.segment, at)
    if (d <= PREFER_WITHIN_M && (!best || d < best.d)) best = { face, d }
  }
  if (best && (!hit || best.d <= hit.distM + PREFER_SLACK_M)) return best.face
  return hit?.face ?? null
}

/** An unfinished drive, as remembered on the device between visits. */
export type OpenDrive = {
  startedAt: number
  /** The saved spot when the drive started (it starts from the car), so a spot saved since closes the question. */
  carId: string | null
  /** The blocks the drive offered. */
  faces: string[]
  /** The last fix the app saw. */
  last?: { at: LngLat; t: number; speed: number | null }
  /** Where it looked parked, if it noticed. */
  park?: { at: LngLat; since: number }
}

/** Older than this, an unfinished drive is too stale to ask about. */
export const OPEN_DRIVE_MAX_MS = 18 * 3600_000

/**
 * On opening the app with a drive that never ended in Save spot: where to ask about, or null to say nothing. The
 * spot it noticed wins; failing that, the last place the app saw the phone, if it wasn't driving then. Seen last
 * while driving, there's no block to suggest (`at` null), but `near` is where to look on the map.
 */
export function forgottenSpot(
  d: OpenDrive | null,
  carId: string | null,
  now: number,
): { at: LngLat | null; since: number; near: LngLat } | null {
  if (!d || d.carId !== carId || now - d.startedAt > OPEN_DRIVE_MAX_MS) return null
  if (d.park) return { at: d.park.at, since: d.park.since, near: d.park.at }
  if (!d.last) return null
  const slow = d.last.speed == null || d.last.speed <= DRIVING_MPS
  return { at: slow ? d.last.at : null, since: d.last.t, near: d.last.at }
}
