import type { DrivenBlock } from './router.ts'
import { nyParts } from './time.ts'

/**
 * Suspected traffic camera locations, for a quiet heads-up during a drive (DODGER-252). NYC publishes no list of them,
 * so scripts/build-data/cameras.ts recovers them from camera tickets (each names the camera's direction and cross
 * street) and DOT's bus lane list, and writes one small file per tile under data/cameras/ (Coverage.cameras). They are
 * suspected locations: a camera can move, a new one shows up only once its tickets do, and a site is the block, not
 * the pole. Plate readers aren't traffic cameras and aren't here.
 *
 * - speed: a school zone speed camera on the block, watching traffic in `dir`. 24/7 since 2022.
 * - redLight: a red light camera at the corner the block runs into, in `dir`. 24/7.
 * - busLane: a bus lane on the block enforced by camera: a fixed DOT camera (`fixed`), or MTA cameras on the buses
 *   (ACE) on a route that gets bus lane tickets. Only while the lane is in force (`hours`).
 */
export type CameraKind = 'speed' | 'redLight' | 'busLane'

/** Days as a bitmask, bit 0 = Sunday (Weekday): 62 is Monday to Friday, 127 every day. */
export type LaneWindow = [days: number, start: number, end: number]

export type CameraSite = {
  seg: number
  /** 1 = traffic along the segment's nodes, -1 = against them, 0 = either way. */
  dir: 1 | -1 | 0
  kind: CameraKind
  /** busLane: when the lane is in force, minutes after midnight (end <= start runs past midnight). Absent: always. */
  hours?: LaneWindow[]
  /** busLane: a fixed DOT camera was found on this block, not only the cameras on buses. */
  fixed?: true
}

/** One tile's sites, data/cameras/<key>-<hash>.json. */
export type CameraTile = { version: 1; key: string; sites: CameraSite[] }

/** Sites by segment number. */
export type CameraIndex = Map<number, CameraSite[]>

export function indexCameras(tiles: CameraTile[]): CameraIndex {
  const out: CameraIndex = new Map()
  for (const t of tiles)
    for (const s of t.sites) {
      const list = out.get(s.seg)
      if (list) list.push(s)
      else out.set(s.seg, [s])
    }
  return out
}

/** The lane window in force at `at`, or null. A lane with no hours is always in force. */
export function laneWindowAt(hours: LaneWindow[] | undefined, at: Date): LaneWindow | 'always' | null {
  if (!hours?.length) return 'always'
  const p = nyParts(at)
  const yesterday = (p.weekday + 6) % 7
  for (const w of hours) {
    const [days, start, end] = w
    if (end > start) {
      if (days & (1 << p.weekday) && p.minutes >= start && p.minutes < end) return w
    } else {
      // Past midnight: the evening part counts for today, the morning part for the day it started.
      if ((days & (1 << p.weekday) && p.minutes >= start) || (days & (1 << yesterday) && p.minutes < end)) return w
    }
  }
  return null
}

/** How far ahead a camera is said, in meters: about a block, enough to read one line before reaching it. */
export const CAMERA_AHEAD_M = 150

export type CameraAhead = {
  site: CameraSite
  /** Meters from where the car is to the camera: to the corner for a red light, to the block for the rest (0 on it). */
  distM: number
  /** Index into the route's path of the block it's on. */
  block: number
  /** busLane: the window in force now, or 'always'. */
  window?: LaneWindow | 'always'
}

/**
 * The nearest suspected camera ahead on the route, within `aheadM` of `atM` (meters along the drive, as
 * Route.path counts them), on a block driven in the camera's direction. A red light camera counts until the corner;
 * a speed or bus lane camera while the block is ahead or the car is on it. A bus lane counts only while in force.
 */
export function cameraAhead(
  path: DrivenBlock[],
  index: CameraIndex,
  atM: number,
  now: Date,
  aheadM = CAMERA_AHEAD_M,
): CameraAhead | null {
  if (!index.size) return null
  let best: CameraAhead | null = null
  for (let i = 0; i < path.length; i++) {
    const b = path[i]
    const end = b.startM + b.m
    if (end <= atM) continue
    if (b.startM - atM > aheadM) break
    for (const site of index.get(b.seg) ?? []) {
      if (site.dir !== 0 && site.dir !== b.dir) continue
      const distM = Math.max(0, (site.kind === 'redLight' ? end : b.startM) - atM)
      if (distM > aheadM) continue
      let window: CameraAhead['window']
      if (site.kind === 'busLane') {
        const w = laneWindowAt(site.hours, now)
        if (!w) continue
        window = w
      }
      if (!best || distM < best.distM) best = { site, distM, block: i, ...(window ? { window } : {}) }
    }
  }
  return best
}
