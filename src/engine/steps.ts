import type { Route, RouteStop } from './router.ts'
import { FULL_RUNWAY_HOURS, gradeScore } from './grade.ts'
import { bearing, turnBetween, type Turn } from './line.ts'
import type { Dataset } from './types.ts'
import type { ZoneLimits } from './zones.ts'

/** One stop of a guided drive: the block to check and how to get there from the previous one. */
export type DriveStep = {
  n: number
  /** Index into Route.path of the block to check. */
  edge: number
  /** The curbs on that block worth checking (one per side on a one-way street). */
  stops: RouteStop[]
  look: 'both' | 'right'
  /** Streets to drive from the previous stop, in order, ending with the block's own street. */
  via: string[]
  /** The turn onto each street in `via`; null for the street the drive starts on. */
  turns: (Turn | null)[]
  /** Where each street in `via` begins, in meters along the drive. */
  viaM: number[]
  /** Where the block to check begins, in meters along the drive. */
  blockM: number
  /** The stretch of the drive for this leg, in meters from the start. */
  fromM: number
  toM: number
  nextTicket: Date | null
  runwayHours: number
  walkMinutes: number
  /** Each curb worth checking on this block, from the driver's seat, best first. */
  sides: { faceId: string; side: 'left' | 'right'; score: number }[]
  /** The best score on this block, out of 100. */
  score: number
}

/** The route as stops in the order they're driven past, with the streets between them. */
export function driveSteps(route: Route, ds: Dataset, zones: ZoneLimits, max = 40): DriveStep[] {
  // Only curbs worth stopping for; older saved routes don't say, so keep all of theirs.
  const byAt = route.stops.filter((s) => s.worthChecking !== false).sort((a, b) => a.atM - b.atM)
  const finite = byAt.map((s) => s.runwayHours).filter((h) => isFinite(h))
  const bestRunwayHours = byAt.some((s) => !isFinite(s.runwayHours)) ? FULL_RUNWAY_HOURS : Math.max(1, ...finite)
  const groups: RouteStop[][] = []
  for (const s of byAt) {
    const last = groups.at(-1)
    if (last && last[0].edge === s.edge && s.edge !== undefined) last.push(s)
    else groups.push([s])
  }
  const steps: DriveStep[] = []
  let prevEdge = -1
  let prevM = 0
  for (const g of groups.slice(0, max)) {
    const edge = g[0].edge
    const best = g.reduce((a, b) => (b.runwayHours > a.runwayHours ? b : a))
    let via: string[] = []
    const turns: (Turn | null)[] = []
    const viaM: number[] = []
    let toM = route.totalM
    if (route.path && edge !== undefined) {
      const path = route.path
      for (let k = prevEdge + 1; k <= edge; k++) {
        const name = ds.segments[path[k].seg].name
        // A U-turn (at a dead end) is its own instruction even though the street doesn't change.
        const uturn = k > 0 && path[k - 1].seg === path[k].seg && path[k - 1].dir !== path[k].dir
        if (uturn && name) {
          via.push(name)
          turns.push('uturn')
          viaM.push(path[k].startM)
          continue
        }
        if (!name || via.at(-1) === name) continue
        // Still on the street the previous stop was on: no turn to make.
        if (k > 0 && k === prevEdge + 1 && ds.segments[path[k - 1].seg].name === name) {
          via.push(name)
          turns.push('straight')
          viaM.push(path[k].startM)
          continue
        }
        via.push(name)
        viaM.push(path[k].startM)
        turns.push(k === 0 ? null : turnBetween(heading(ds, path[k - 1], 'end'), heading(ds, path[k], 'start')))
      }
      toM = route.path[edge].startM + route.path[edge].m
    } else via = []
    const dir = route.path?.[edge]?.dir ?? 1
    const sides = g
      .map((st) => {
        const face = ds.blockFaces.find((f) => f.id === st.faceId)
        const score = gradeScore({
          runwayHours: st.runwayHours,
          bestRunwayHours,
          walkMinutes: st.walkMinutes,
          zones,
          partialCurb: !!st.stretch,
        })
        const side: 'left' | 'right' = (face?.side === 'R') === (dir === 1) ? 'right' : 'left'
        return { faceId: st.faceId, side, score }
      })
      .sort((a, b) => b.score - a.score)
    steps.push({
      n: steps.length + 1,
      sides,
      score: sides[0].score,
      edge,
      stops: g,
      look: g.length > 1 ? 'both' : (g[0].look ?? 'right'),
      via,
      turns,
      viaM,
      blockM: route.path && edge !== undefined ? route.path[edge].startM : prevM,
      fromM: prevM,
      toM,
      nextTicket: best.nextTicket,
      runwayHours: best.runwayHours,
      walkMinutes: Math.min(...g.map((s) => s.walkMinutes)),
    })
    prevEdge = edge
    prevM = toM
  }
  return steps
}

/** Heading of a driven block at its start or end. */
function heading(ds: Dataset, b: { seg: number; dir: 1 | -1 }, at: 'start' | 'end'): number {
  const ids = ds.segments[b.seg].nodes
  const pts = (b.dir === 1 ? ids : [...ids].reverse()).map((i) => ds.nodes[i])
  return at === 'start' ? bearing(pts[0], pts[1]) : bearing(pts.at(-2)!, pts.at(-1)!)
}
