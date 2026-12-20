import { haversineMeters, type LngLat } from './geo.ts'
import { locateOnLine, sliceLine } from './line.ts'
import type { Route } from './router.ts'
import type { BlockFace } from './types.ts'

/** A curb the drive went past on the way to the spot: worth a look (ok) or not, and which side of the car it was on. */
export type LapCheck = { atM: number; ok: boolean; side: 'left' | 'right' }

/** The search, replayed: the line driven up to the spot, the curbs checked along it, and the blocks covered. */
export type Lap = { line: LngLat[]; lengthM: number; checks: LapCheck[]; blocks: number }

/**
 * Cut a route down to the part actually driven before parking at `parkedAt`, and list the curbs it checked on the
 * way: its stops (ok) and the curbs it left out for a reason (not ok). Each check is placed halfway along its block.
 *
 * A drive often passes the same street twice, most often the block it started from, which is also where a short
 * drive tends to end. `reached` is the stretch of the route the guide was on when you parked (meters along it):
 * the spot is looked for there first, so the replay doesn't stop at the first pass, a few meters in.
 */
export function buildLap(
  route: Route,
  parkedAt: LngLat,
  faces: Map<string, BlockFace>,
  reached?: { fromM: number; toM: number },
): Lap {
  const near = reached
    ? locateOnLine(route.polyline, parkedAt, Math.max(0, reached.fromM - 50), reached.toM + 30)
    : null
  const hit = near && near.offM < 80 ? near : locateOnLine(route.polyline, parkedAt, 0)
  const end = hit && hit.offM < 80 ? hit.alongM : route.totalM
  const line = sliceLine(route.polyline, 0, end)
  let lengthM = 0
  for (let i = 1; i < line.length; i++) lengthM += haversineMeters(line[i - 1], line[i])
  const path = route.path ?? []
  const driven = path.filter((b) => b.startM < end)
  // A face's L/R is relative to its segment's direction; driving the segment backwards swaps them.
  const sideOf = (face: BlockFace, dir: 1 | -1): 'left' | 'right' =>
    (face.side === 'L') === (dir === 1) ? 'left' : 'right'

  const checks: LapCheck[] = []
  for (const s of route.stops) {
    if (s.atM > end) continue
    const face = faces.get(s.faceId)
    const block = path[s.edge]
    if (!face || !block) continue
    checks.push({ atM: Math.min(s.atM, end), ok: true, side: sideOf(face, block.dir) })
  }
  for (const [faceId, why] of Object.entries(route.leftOut ?? {})) {
    if (why.why === 'checked') continue
    const face = faces.get(faceId)
    if (!face) continue
    const block = driven.find((b) => b.seg === face.segment)
    if (!block) continue
    checks.push({ atM: Math.max(0, Math.min(block.startM + block.m / 2, end)), ok: false, side: sideOf(face, block.dir) })
  }
  checks.sort((a, b) => a.atM - b.atM)
  return { line, lengthM, checks, blocks: new Set(driven.map((b) => b.seg)).size }
}

/** Moves in a row, most recent first, that ended without a ticket. */
export function cleanStreak(history: { ticket: boolean }[]): number {
  let n = 0
  for (let i = history.length - 1; i >= 0 && !history[i].ticket; i--) n++
  return n
}

/**
 * Whether a drive earns the Victory Lap. A search of 25 minutes or more doesn't: nobody wants a replay of that, so
 * the app shows a plain "you're parked" note instead.
 */
export const earnsVictoryLap = (searchMinutes: number | undefined) => searchMinutes == null || searchMinutes < 25
