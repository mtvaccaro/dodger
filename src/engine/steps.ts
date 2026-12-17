import type { Route, RouteStop } from './router.ts'
import type { Dataset } from './types.ts'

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
  /** The stretch of the drive for this leg, in meters from the start. */
  fromM: number
  toM: number
  nextTicket: Date | null
  runwayHours: number
  walkMinutes: number
}

/** The route as stops in the order they're driven past, with the streets between them. */
export function driveSteps(route: Route, ds: Dataset, max = 40): DriveStep[] {
  // Only curbs worth stopping for; older saved routes don't say, so keep all of theirs.
  const byAt = route.stops.filter((s) => s.worthChecking !== false).sort((a, b) => a.atM - b.atM)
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
    let toM = route.totalM
    if (route.path && edge !== undefined) {
      const blocks = route.path.slice(prevEdge + 1, edge + 1)
      for (const b of blocks) {
        const name = ds.segments[b.seg].name
        if (name && via.at(-1) !== name) via.push(name)
      }
      toM = route.path[edge].startM + route.path[edge].m
    } else via = []
    steps.push({
      n: steps.length + 1,
      edge,
      stops: g,
      look: g.length > 1 ? 'both' : (g[0].look ?? 'right'),
      via,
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
