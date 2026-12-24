import type { LeftOut, Route, RouteStop } from './router.ts'
import { FULL_RUNWAY_HOURS, gradeScore } from './grade.ts'
import { bearing, turnBetween, type Turn } from './line.ts'
import type { Dataset } from './types.ts'
import type { ZoneLimits } from './zones.ts'

/**
 * One curb of the block to check, from the driver's seat.
 * - best / look: worth a look (look = about as good as the best side); worse: legal, but the other side is better.
 * - out: you could park there, but it's not worth it (see `why`).
 * - cant: there's nothing to look for: the oncoming curb of a two-way street, a right-side-only setting, or no curb.
 */
type CurbAt = { side: 'left' | 'right'; faceId: string | null }
export type Curb =
  | (CurbAt & {
      state: 'best' | 'look' | 'worse'
      score: number
      /** Next ticketable time on this curb. */ until?: Date | null
    })
  | (CurbAt & { state: 'out'; why: LeftOut })
  | (CurbAt & { state: 'cant'; why: 'oncoming' | 'rightOnly' | 'noCurb' })

/** Scores within this of the best side count as just as good. */
const CLOSE_SCORE = 10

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
  /** Left and right curb, always both, so the card can say why one side isn't worth a look. */
  curbs: [Curb, Curb]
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
  const scoreOf = (st: RouteStop) =>
    gradeScore({
      runwayHours: st.runwayHours,
      bestRunwayHours,
      walkMinutes: st.walkEffort ?? st.walkMinutes,
      zones,
      partialCurb: !!st.stretch,
      metered: !!st.meter,
    })
  const steps: DriveStep[] = []
  /** Curbs already driven past as stops, for "checked". */
  const seen = new Set<string>()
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
        const score = scoreOf(st)
        const side: 'left' | 'right' = (face?.side === 'R') === (dir === 1) ? 'right' : 'left'
        return { faceId: st.faceId, side, score }
      })
      .sort((a, b) => b.score - a.score)
    steps.push({
      n: steps.length + 1,
      curbs: curbsFor(ds, route, edge, dir, g, sides, seen, scoreOf),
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

/** Both curbs of a stop's block: scored, left out with a reason, or not parkable from this lane. */
function curbsFor(
  ds: Dataset,
  route: Route,
  edge: number | undefined,
  dir: 1 | -1,
  stops: RouteStop[],
  sides: DriveStep['sides'],
  seen: Set<string>,
  scoreOf: (st: RouteStop) => number,
): [Curb, Curb] {
  const seg = route.path && edge !== undefined ? route.path[edge].seg : undefined
  const oneway = seg !== undefined ? ds.segments[seg].oneway : null
  // Other curbs on this block the route also passes (legal, just not worth a stop in this pass).
  const passing = new Map(
    route.stops.filter((x) => x.edge === edge && edge !== undefined).map((x) => [x.faceId, x] as const),
  )
  const scored = new Map(sides.map((x) => [x.side, x]))
  const curb = (side: 'left' | 'right'): Curb => {
    const hit = scored.get(side)
    if (hit) {
      const until = stops.find((x) => x.faceId === hit.faceId)?.nextTicket ?? null
      return { side, faceId: hit.faceId, state: 'look', score: hit.score, until }
    }
    if (seg === undefined) return { side, faceId: null, state: 'cant', why: 'noCurb' }
    // Right curb is the face on the right of the direction the segment is drawn in, when driving that way.
    const letter = (side === 'right') === (dir === 1) ? 'R' : 'L'
    const id = `${seg}${letter}`
    if (!ds.blockFaces.some((f) => f.id === id)) return { side, faceId: null, state: 'cant', why: 'noCurb' }
    if (side === 'left' && oneway !== 1) return { side, faceId: id, state: 'cant', why: 'oncoming' }
    if (side === 'left' && stops[0]?.look === 'right') return { side, faceId: id, state: 'cant', why: 'rightOnly' }
    if (seen.has(id)) return { side, faceId: id, state: 'out', why: { why: 'checked' } }
    // Legal, but in a later pass than this stop's: a fallback if the good side is full.
    const later = passing.get(id)
    if (later) return { side, faceId: id, state: 'look', score: scoreOf(later), until: later.nextTicket }
    const why = route.leftOut?.[id]
    return why ? { side, faceId: id, state: 'out', why } : { side, faceId: id, state: 'out', why: { why: 'checked' } }
  }
  const out: [Curb, Curb] = [curb('left'), curb('right')]
  // Label the scored sides against each other: the higher one is best, a close second is also good.
  const scores = out.flatMap((c) => (c.state === 'look' ? [c.score] : []))
  const top = Math.max(...scores)
  let named = false
  for (const c of out) {
    if (c.state !== 'look') continue
    if (c.score === top && !named) {
      c.state = 'best'
      named = true
    } else if (top - c.score > CLOSE_SCORE) c.state = 'worse'
  }
  for (const x of stops) seen.add(x.faceId)
  return out
}

/**
 * The leg to show while driving, `m` meters along the route. With the guide's own step (`at`), every view names the
 * same block as the drive card; without one (the stand-alone 3D drive), it's the first leg not yet driven past.
 * `checking`: on that leg's block, or past it until the guide moves on.
 */
export function legAt(steps: DriveStep[], m: number, at?: number | null): { step: DriveStep | null; checking: boolean } {
  const step =
    at != null ? (steps[Math.min(Math.max(0, at), steps.length - 1)] ?? null) : (steps.find((s) => s.toM > m) ?? null)
  const checking = !!step && m >= step.blockM - 2 && (at != null || m <= step.toM)
  return { step, checking }
}

/** A side has to stay legal at least this much longer than the other to be worth aiming for. */
const AIM_GAP_HOURS = 24

/** Hours a curb stays legal from `now`: Infinity with nothing coming up, null when it isn't a place to park. */
export function curbHours(c: Curb, now: Date): number | null {
  if (c.state !== 'best' && c.state !== 'look' && c.state !== 'worse') return null
  if (c.until === undefined) return null
  if (c.until === null) return Infinity
  return Math.max(0, (c.until.getTime() - now.getTime()) / 3_600_000)
}

/**
 * The side to aim for when both sides are legal but one is clearly better: it stays legal at least a day longer, or
 * the other side scored well below it. Null when the sides are about even, or only one side is legal (then there's no
 * choice to make).
 */
export function aimSide(curbs: readonly Curb[], now: Date): 'left' | 'right' | null {
  const legal = curbs.filter((c) => c.state === 'best' || c.state === 'look' || c.state === 'worse')
  if (legal.length !== 2) return null
  const best = legal.find((c) => c.state === 'best')
  const other = legal.find((c) => c !== best)
  if (!best || !other) return null
  if (other.state === 'worse') return best.side
  const a = curbHours(best, now)
  const b = curbHours(other, now)
  if (a == null || b == null || a === b) return null
  const hi = a > b ? best : other
  return Math.abs(a - b) >= AIM_GAP_HOURS ? hi.side : null
}
