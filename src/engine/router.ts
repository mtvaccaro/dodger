import type { Calendar } from './calendar.ts'
import { haversineMeters, type LngLat } from './geo.ts'
import { MinHeap } from './heap.ts'
import { locateOnLine, sliceLine } from './line.ts'
import { activeCleaningEnd, HORIZON_DAYS, nextTicketable, nextWindow } from './runway.ts'
import { bestStretch } from './stretch.ts'
import { nyDay } from './time.ts'
import type { BlockFace, Dataset, DisqualifyReason, Rule } from './types.ts'
import type { WalkInfo, Zone } from './zones.ts'

export type RouteParams = {
  start: LngLat
  startAt: Date
  /** Move-by time. null = Max Runway: rank purely by how late the next ticket is. */
  target: Date | null
  /** Faces whose runway is shorter than this are left out. */
  minRunwayHours: number
  carCurbM: number
  includeRed: boolean
  rightSidePreferred: boolean
  /** Stop adding passes once the route is this long. */
  maxRouteM: number
  /** Curbs to leave out, e.g. ones already checked on this drive before a reroute. */
  skipFaces?: string[]
  /**
   * Also offer metered curbs, for a short stop you'll pay for. A curb whose only problem is a meter is offered if it
   * stays legal for METERED_MIN_HOURS besides the meter, marked with `meter`, and put in a "Metered" bucket. Where it
   * saves real time over the free curbs you'd likely end up on, it's checked alongside the best of them; otherwise
   * after the free curbs in its zone.
   */
  includeMetered?: boolean
}

/** A start this close to a corner starts there; farther, it starts on the block it's on. */
const START_SNAP_M = 15
/** How far from a street a start can be and still count as on it (a car parked at the curb, GPS drift). */
const START_BLOCK_M = 40

/** A metered curb is a short stop: it only has to stay legal (meters aside) this long. */
export const METERED_MIN_HOURS = 2

/** Minutes a metered curb has to save over the likely free spot to be checked alongside the best free curbs. */
export const METER_WORTH_MIN = 5
/** Rough driving pace on brownstone blocks, stop signs and double-parkers included. */
const DRIVE_M_PER_MIN = 250
/** You may not find room at the first free curbs, so a metered curb is weighed against the third-best. */
const FREE_ODDS = 3

/** A metered curb offered as a paid, short-term spot. */
export type MeterInfo = {
  /** Minutes saved (driving there, plus walking there and back) over the likely free spot; null when nothing's free. */
  savesMinutes?: number | null
  /** The curb's meter rules, for the hours. */
  rules: Rule[]
  /** The next time payment is due (now, if `payFrom` is at or before the start) and when that stretch ends. */
  payFrom: Date | null
  payUntil: Date | null
}

export const DEFAULT_ROUTE: Omit<RouteParams, 'start' | 'startAt' | 'carCurbM'> = {
  target: null,
  minRunwayHours: 12,
  includeRed: false,
  rightSidePreferred: false,
  maxRouteM: 12_000,
}

/** A block-face the route passes, in the order the driver reaches it. */
export type RouteStop = {
  faceId: string
  /** 1 = best runway. */
  bucket: number
  zone: Zone
  /** null = no restriction within the horizon. */
  nextTicket: Date | null
  runwayHours: number
  walkMinutes: number
  /** The walk as scores see it (a block painted "always" counts as green). Older saved routes lack it. */
  walkEffort?: number
  /** Set when the face's street cleaning is ending soon: stay in the car until this time, then it's legal. */
  justSweptUntil?: Date
  /** Meters driven from the start when the driver reaches this face. */
  atM: number
  /** Index into Route.path of the block where this face is passed. */
  edge: number
  /**
   * True when this curb is as good as what the drive is looking for at that point. False for a worse curb that the
   * drive only passes on its way somewhere better.
   */
  worthChecking: boolean
  /** Which curbs to check from the car on that block: both on a one-way street, else the right. */
  look: 'both' | 'right'
  /** Set when part of the curb has a shorter-lived rule: the stretch to use, in meters from the face's start. */
  stretch?: { fromM: number; toM: number; avoided: Rule[] }
  /** Set for a metered curb, offered only when metered parking was asked for: pay during these hours. */
  meter?: MeterInfo
}

export type Bucket = { index: number; label: string; meetsTarget: boolean; metered?: boolean }

/** One block driven, in order: the segment, its direction, and where it starts along the drive. */
export type DrivenBlock = { seg: number; dir: 1 | -1; startM: number; m: number }

export type Route = {
  polyline: LngLat[]
  /** Blocks driven, in order. Older saved routes lack it. */
  path?: DrivenBlock[]
  stops: RouteStop[]
  buckets: Bucket[]
  totalM: number
  /** Meters driven past faces that were not on the current pass. */
  deadheadM: number
  /** Why each curb on a driven block that isn't a stop was left out. Older saved routes lack it. */
  leftOut?: Record<string, LeftOut>
  /** Block sides within the walk left out only because no rules are on file for them. Older saved routes lack it. */
  noRules?: number
}

/** Why a curb isn't worth a look: no parking there, too little curb, too far, or legal only briefly. */
export type LeftOut =
  | { why: 'noParking'; rule: DisqualifyReason }
  | { why: 'tooShort' }
  | { why: 'far' }
  | { why: 'until'; at: Date | null }
  | { why: 'checked' }
  /** You painted the block "never". */
  | { why: 'painted' }

const isMeter = (r: Rule) => r.kind === 'meter'

type Edge = { seg: number; dir: 1 | -1; from: number; to: number; m: number }

/** Directed drive graph at block level: one edge per legal direction of each drivable segment. */
export function buildDriveGraph(ds: Dataset) {
  const out = new Map<number, Edge[]>()
  const add = (e: Edge) => {
    if (!out.has(e.from)) out.set(e.from, [])
    out.get(e.from)!.push(e)
  }
  for (const sg of ds.segments) {
    if (!sg || sg.oneway === null) continue
    const a = sg.nodes[0]
    const b = sg.nodes.at(-1)!
    add({ seg: sg.id, dir: 1, from: a, to: b, m: sg.lengthM })
    if (sg.oneway === 0) add({ seg: sg.id, dir: -1, from: b, to: a, m: sg.lengthM })
  }
  return out
}
export type DriveGraph = ReturnType<typeof buildDriveGraph>

/** Faces a car sees parked-car space on when driving a segment in one direction. */
export function facesCovered(ds: Dataset, seg: number, dir: 1 | -1, rightSidePreferred: boolean): string[] {
  const sg = ds.segments[seg]
  // On a one-way street both curbs are reachable, unless the driver only parks on the right.
  if (sg.oneway === 1 && !rightSidePreferred) return [`${seg}L`, `${seg}R`]
  return [`${seg}${dir === 1 ? 'R' : 'L'}`]
}

/** Turning around on the same block costs this much extra: worth it only at a dead end, never to save a loop. */
export const UTURN_PENALTY_M = 400

const edgeKey = (e: Edge) => e.seg * 2 + (e.dir === 1 ? 0 : 1)
const isUturn = (a: Edge, b: Edge) => a.seg === b.seg && a.dir !== b.dir

/**
 * Shortest drives from `source`, arriving there along `last`. Searched over directed blocks rather than
 * intersections so a U-turn can be charged for. `dist` is the cost of having driven to the end of each block.
 */
function dijkstra(g: DriveGraph, source: number, last: Edge | null) {
  const dist = new Map<number, number>()
  const prev = new Map<number, Edge | null>()
  const heap = new MinHeap<Edge>()
  const relax = (e: Edge, d: number, from: Edge | null) => {
    if (d >= (dist.get(edgeKey(e)) ?? Infinity)) return
    dist.set(edgeKey(e), d)
    prev.set(edgeKey(e), from)
    heap.push(d, e)
  }
  for (const e of g.get(source) ?? []) relax(e, e.m + (last && isUturn(last, e) ? UTURN_PENALTY_M : 0), null)
  while (heap.size) {
    const [d, e] = heap.pop()!
    if (d > dist.get(edgeKey(e))!) continue
    for (const n of g.get(e.to) ?? []) relax(n, d + n.m + (isUturn(e, n) ? UTURN_PENALTY_M : 0), e)
  }
  /** Cost to reach the start of `e`, ready to drive it (including any U-turn onto it). */
  const toStart = (e: Edge) => {
    const d = dist.get(edgeKey(e))
    return d === undefined ? undefined : d - e.m
  }
  /** The blocks to drive before `e`. */
  const pathBefore = (e: Edge): Edge[] => {
    const out: Edge[] = []
    for (let p = prev.get(edgeKey(e)); p; p = prev.get(edgeKey(p))) out.push(p)
    return out.reverse()
  }
  return { toStart, pathBefore }
}

const DAY_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

/** Score every face and group the usable ones into runway buckets. */
export function bucketFaces(
  ds: Dataset,
  walk: Map<string, WalkInfo>,
  cal: Calendar,
  p: Pick<RouteParams, 'startAt' | 'target' | 'minRunwayHours' | 'carCurbM' | 'includeRed' | 'includeMetered'>,
) {
  type Scored = {
    face: BlockFace
    walk: WalkInfo
    next: Date | null
    runwayHours: number
    justSweptUntil?: Date
    stretch?: RouteStop['stretch']
    meter?: MeterInfo
  }
  const scored: Scored[] = []
  const leftOut: Record<string, LeftOut> = {}
  for (const face of ds.blockFaces) {
    const w = walk.get(face.id)
    if (face.disqualified) {
      leftOut[face.id] = { why: 'noParking', rule: face.disqualified }
      continue
    }
    if (face.usableM < p.carCurbM) {
      leftOut[face.id] = { why: 'tooShort' }
      continue
    }
    if (w?.paint === 'never') {
      leftOut[face.id] = { why: 'painted' }
      continue
    }
    // Red is searched only when asked for, except blocks you marked Always OK.
    if (!w || w.zone === 'out' || (w.zone === 'red' && !p.includeRed && w.paint !== 'always')) {
      leftOut[face.id] = { why: 'far' }
      continue
    }

    // "Just Swept": cleaning in progress and ending within 20 minutes. Score runway from when it ends.
    const cleaningEnd = activeCleaningEnd(face.rules, p.startAt, cal)
    const justSwept =
      cleaningEnd && cleaningEnd.getTime() - p.startAt.getTime() <= 20 * 60_000 ? cleaningEnd : undefined
    const from = justSwept ?? p.startAt
    // Some rules (school-day no standing, loading zones) cover only part of a curb: score the best stretch.
    const lengthM = ds.segments[face.segment].lengthM
    const score = (keep: (r: Rule) => boolean) => (rs: Rule[]) => {
      const t = nextTicketable(rs.filter(keep), from, cal)
      return t ? t.at.getTime() : Infinity
    }
    const all = () => true
    let st = bestStretch(face.rules, lengthM, p.carCurbM, score(all))
    let t = nextTicketable(st.rules, from, cal)
    let runwayHours = t ? (t.at.getTime() - p.startAt.getTime()) / 3600_000 : Infinity
    let meter: MeterInfo | undefined
    const meteredMin = Math.min(p.minRunwayHours, METERED_MIN_HOURS)
    if (runwayHours < p.minRunwayHours && p.includeMetered && face.rules.some(isMeter)) {
      // Paying the meter makes the curb legal: score it without its meters, and keep them to show the hours.
      const free = (r: Rule) => !isMeter(r)
      const paid = bestStretch(face.rules, lengthM, p.carCurbM, score(free))
      const meters = paid.rules.filter(isMeter)
      const pt = nextTicketable(paid.rules.filter(free), from, cal)
      const hours = pt ? (pt.at.getTime() - p.startAt.getTime()) / 3600_000 : Infinity
      if (meters.length && hours >= meteredMin) {
        const due = nextWindow(meters, p.startAt, cal)
        st = { ...paid, avoided: paid.avoided.filter(free) }
        t = pt
        runwayHours = hours
        meter = { rules: meters, payFrom: due?.start ?? null, payUntil: due?.end ?? null }
      }
    }
    if (runwayHours < (meter ? meteredMin : p.minRunwayHours)) {
      leftOut[face.id] = { why: 'until', at: t?.at ?? null }
      continue
    }
    const stretch = st.avoided.length ? { fromM: st.fromM, toM: st.toM, avoided: st.avoided } : undefined
    scored.push({ face, walk: w, next: t?.at ?? null, runwayHours, justSweptUntil: justSwept, stretch, meter })
  }

  // Bucket key: meets target, else the New York day of the next ticket (later is better). Metered curbs come last.
  const keyOf = (s: Scored) => {
    if (s.meter) return 'meter'
    if (!s.next || (p.target && s.next >= p.target)) return 'top'
    return nyDay(s.next).key
  }
  const rank = (k: string) => (k === 'top' ? 0 : k === 'meter' ? 2 : 1)
  const keys = [...new Set(scored.map(keyOf))].sort((a, b) => rank(a) - rank(b) || b.localeCompare(a))
  const buckets: Bucket[] = keys.map((k, i) => {
    if (k === 'meter') return { index: i + 1, label: 'Metered: pay to park', meetsTarget: false, metered: true }
    if (k !== 'top') {
      const sample = scored.find((s) => keyOf(s) === k)!.next!
      return { index: i + 1, label: `Good until ${DAY_FMT.format(sample)}`, meetsTarget: false }
    }
    return {
      index: i + 1,
      label: p.target ? `Good past ${DAY_FMT.format(p.target)}` : `No ticket for ${HORIZON_DAYS}+ days`,
      meetsTarget: true,
    }
  })
  const bucketOf = new Map(scored.map((s) => [s.face.id, keys.indexOf(keyOf(s)) + 1]))
  return { scored, buckets, bucketOf, leftOut }
}

/**
 * Build a continuous, one-way-legal sweep: within each bucket (best runway first), cover Green faces, then
 * Yellow, then Red, each time driving to the nearest uncovered required block. Faces passed while driving between
 * targets count as covered, so no block is swept twice on purpose.
 */
export function planRoute(
  ds: Dataset,
  walk: Map<string, WalkInfo>,
  cal: Calendar,
  params: RouteParams,
  graph: DriveGraph = buildDriveGraph(ds),
): Route {
  const all = bucketFaces(ds, walk, cal, params)
  const { buckets, bucketOf } = all
  const skip = new Set(params.skipFaces ?? [])
  const scored = all.scored.filter((s) => !skip.has(s.face.id))
  for (const id of skip) all.leftOut[id] = { why: 'checked' }
  const info = new Map(scored.map((s) => [s.face.id, s]))

  // Required directed edges, indexed by the faces they cover.
  const coverers = new Map<string, Edge[]>()
  for (const edges of graph.values())
    for (const e of edges)
      for (const f of facesCovered(ds, e.seg, e.dir, params.rightSidePreferred)) {
        if (!info.has(f)) continue
        if (!coverers.has(f)) coverers.set(f, [])
        coverers.get(f)!.push(e)
      }

  // Start at the nearest end of a drivable segment.
  let at = -1
  let bestD = Infinity
  for (const n of graph.keys()) {
    const d = haversineMeters(params.start, ds.nodes[n])
    if (d < bestD) {
      bestD = d
      at = n
    }
  }
  // Parked mid-block: the drive starts on the car's own block, in a legal direction, so it begins where the car is
  // rather than at the nearest corner. Two-way, it heads for the nearer end.
  let startEdge: Edge | null = null
  /** How far along the start block the car is: the drive is drawn and measured from there, not the corner behind. */
  let startAlongM = 0
  if (bestD > START_SNAP_M) {
    let best = { off: START_BLOCK_M, left: Infinity }
    for (const edges of graph.values())
      for (const e of edges) {
        const ids = ds.segments[e.seg].nodes
        const line = (e.dir === 1 ? ids : [...ids].reverse()).map((i) => ds.nodes[i])
        const hit = locateOnLine(line, params.start, 0)
        if (!hit) continue
        const left = e.m - hit.alongM
        if (hit.offM < best.off - 1 || (Math.abs(hit.offM - best.off) <= 1 && left < best.left)) {
          best = { off: hit.offM, left }
          startEdge = e
          startAlongM = Math.max(0, Math.min(hit.alongM, e.m))
        }
      }
    if (startEdge) at = startEdge.from
  }

  // Weigh each metered curb by the time it saves: the drive to it plus the walk there and back, against the free curb
  // you'd likely end up on (the third-best of the best free bucket). One that saves enough is checked with them.
  const fromStart = dijkstra(graph, at, null)
  const costOf = (s: (typeof scored)[number]) => {
    let drive = Infinity
    for (const e of coverers.get(s.face.id) ?? []) drive = Math.min(drive, (fromStart.toStart(e) ?? Infinity) + e.m / 2)
    return drive / DRIVE_M_PER_MIN + 2 * s.walk.minutes
  }
  const firstFree = Math.min(...scored.filter((s) => !s.meter).map((s) => bucketOf.get(s.face.id)!))
  const freeCosts = scored
    .filter((s) => !s.meter && bucketOf.get(s.face.id) === firstFree)
    .map(costOf)
    .sort((a, b) => a - b)
  const likelyFree = freeCosts.length ? freeCosts[Math.min(FREE_ODDS, freeCosts.length) - 1] : Infinity
  const worthIt = new Set<string>()
  for (const s of scored) {
    if (!s.meter) continue
    const saves = likelyFree - costOf(s)
    s.meter.savesMinutes = Number.isFinite(saves)
      ? Math.max(0, Math.round(saves))
      : Number.isFinite(likelyFree)
        ? 0
        : null
    if (Number.isFinite(likelyFree) && saves >= METER_WORTH_MIN) worthIt.add(s.face.id)
  }

  // Pass order: Just Swept faces lead their zone; then bucket by bucket, Green → Yellow → Red. A metered curb that
  // saves real time is checked first in its zone, ahead of the free curbs; the rest follow the last free pass there.
  const zones: Zone[] = ['green', 'yellow', 'red']
  const passes: Set<string>[] = []
  const passZone: Zone[] = []
  for (const b of buckets) {
    if (b.metered) continue
    for (const z of zones) {
      const inZone = scored.filter((s) => s.walk.zone === z && bucketOf.get(s.face.id) === b.index)
      const swept = inZone.filter((s) => s.justSweptUntil)
      if (b.index === 1 && swept.length) {
        passes.push(new Set(swept.map((s) => s.face.id)))
        passZone.push(z)
      }
      passes.push(new Set(inZone.filter((s) => !(b.index === 1 && s.justSweptUntil)).map((s) => s.face.id)))
      passZone.push(z)
    }
  }
  // Just Swept faces outside bucket 1 still go first in their zone of bucket 1's passes.
  const lateSwept = scored.filter((s) => s.justSweptUntil && !s.meter && bucketOf.get(s.face.id) !== 1)
  for (const s of lateSwept) {
    for (const pass of passes) pass.delete(s.face.id)
    const zi = zones.indexOf(s.walk.zone)
    passes.splice(zi, 0, new Set([s.face.id]))
    passZone.splice(zi, 0, s.walk.zone)
  }
  for (const z of zones) {
    const metered = scored.filter((s) => s.meter && s.walk.zone === z && !worthIt.has(s.face.id))
    if (!metered.length) continue
    passes.splice(passZone.lastIndexOf(z) + 1 || passes.length, 0, new Set(metered.map((s) => s.face.id)))
    passZone.splice(passZone.lastIndexOf(z) + 1 || passZone.length, 0, z)
  }
  for (const z of zones) {
    const worth = scored.filter((s) => worthIt.has(s.face.id) && s.walk.zone === z)
    if (!worth.length) continue
    const i = passZone.indexOf(z)
    passes.splice(i < 0 ? passes.length : i, 0, new Set(worth.map((s) => s.face.id)))
    passZone.splice(i < 0 ? passZone.length : i, 0, z)
  }

  const covered = new Set<string>()
  const stops: RouteStop[] = []
  const driven: Edge[] = []
  let totalM = 0
  let deadheadM = 0

  // The bucket each pass is looking for: a passed curb is worth checking if it's at least that good.
  const passBucket = new Map(passes.map((p) => [p, Math.min(...[...p].map((f) => bucketOf.get(f) ?? Infinity))]))
  // A metered curb passed on the way is worth a look when it's no farther a walk than what the pass is after.
  const passZoneRank = new Map(passes.map((p, i) => [p, zones.indexOf(passZone[i])]))
  const worth = (s: (typeof scored)[number], pass: Set<string>) =>
    pass.has(s.face.id) ||
    bucketOf.get(s.face.id)! <= (passBucket.get(pass) ?? Infinity) ||
    (!!s.meter && zones.indexOf(s.walk.zone) <= (passZoneRank.get(pass) ?? -1))
  const drive = (e: Edge, pass: Set<string>) => {
    driven.push(e)
    let useful = false
    for (const f of facesCovered(ds, e.seg, e.dir, params.rightSidePreferred)) {
      const s = info.get(f)
      if (!s || covered.has(f)) continue
      covered.add(f)
      if (pass.has(f)) useful = true
      stops.push({
        faceId: f,
        bucket: bucketOf.get(f)!,
        zone: s.walk.zone,
        nextTicket: s.next,
        runwayHours: s.runwayHours,
        walkMinutes: s.walk.minutes,
        walkEffort: s.walk.effort,
        justSweptUntil: s.justSweptUntil,
        atM: totalM + e.m / 2,
        edge: driven.length - 1,
        worthChecking: worth(s, pass),
        look: ds.segments[e.seg].oneway === 1 && !params.rightSidePreferred ? 'both' : 'right',
        stretch: s.stretch,
        meter: s.meter,
      })
    }
    totalM += e.m
    if (!useful) deadheadM += e.m
    at = e.to
  }

  if (startEdge) drive(startEdge, passes[0] ?? new Set())
  for (const pass of passes) {
    if (totalM >= params.maxRouteM) break
    for (;;) {
      const remaining = [...pass].filter((f) => !covered.has(f))
      if (!remaining.length || totalM >= params.maxRouteM) break
      const { toStart, pathBefore } = dijkstra(graph, at, driven.at(-1) ?? null)
      let pick: Edge | null = null
      let pickScore = Infinity
      for (const f of remaining) {
        for (const e of coverers.get(f) ?? []) {
          const d = toStart(e)
          if (d === undefined) continue
          // Prefer near edges; break ties toward edges that sweep more of this pass and quieter blocks.
          const gain = facesCovered(ds, e.seg, e.dir, params.rightSidePreferred).filter(
            (x) => pass.has(x) && !covered.has(x),
          ).length
          const score = d - gain * 15 + (info.get(f)!.face.density ?? 0) * 0.05
          if (score < pickScore) {
            pickScore = score
            pick = e
          }
        }
      }
      if (!pick) {
        // Nothing left in this pass is reachable from here (one-way dead end or outside the graph).
        for (const f of remaining) covered.add(f)
        break
      }
      for (const e of pathBefore(pick)) drive(e, pass)
      drive(pick, pass)
    }
  }

  let polyline: LngLat[] = []
  for (const e of driven) {
    const ids = ds.segments[e.seg].nodes
    const pts = (e.dir === 1 ? ids : [...ids].reverse()).map((i) => ds.nodes[i])
    polyline.push(...(polyline.length ? pts.slice(1) : pts))
  }
  // Parked mid-block: the drive starts at the car. Meters along the route count from there, so the first block
  // starts behind 0 (its geometry stays whole for anything that maps meters onto a block).
  const skipM = startEdge && driven[0] === startEdge ? startAlongM : 0
  if (skipM > 0) {
    polyline = sliceLine(polyline, skipM, Infinity)
    totalM -= skipM
    for (const s of stops) s.atM = Math.max(0, s.atM - skipM)
  }
  let startM = -skipM
  const path: DrivenBlock[] = driven.map((e) => {
    const b = { seg: e.seg, dir: e.dir, startM: Math.round(startM), m: Math.round(e.m) }
    startM += e.m
    return b
  })
  // Reasons only for curbs the drive passes, which is all the card ever asks about.
  const leftOut: Record<string, LeftOut> = {}
  for (const d of path) for (const id of [`${d.seg}L`, `${d.seg}R`]) if (all.leftOut[id]) leftOut[id] = all.leftOut[id]
  return {
    polyline,
    path,
    stops,
    buckets,
    totalM: Math.round(totalM),
    deadheadM: Math.round(deadheadM),
    leftOut,
    noRules: ds.blockFaces.filter((f) => {
      const w = walk.get(f.id)
      const reach = !!w && w.zone !== 'out' && (w.zone !== 'red' || params.includeRed || w.paint === 'always')
      return f.disqualified === 'noData' && reach
    }).length,
  }
}
