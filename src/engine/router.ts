import type { Calendar } from './calendar.ts'
import { haversineMeters, type LngLat } from './geo.ts'
import { MinHeap } from './heap.ts'
import { activeCleaningEnd, HORIZON_DAYS, nextTicketable } from './runway.ts'
import { bestStretch } from './stretch.ts'
import { nyDay } from './time.ts'
import type { BlockFace, Dataset, Rule } from './types.ts'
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
}

export type Bucket = { index: number; label: string; meetsTarget: boolean }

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
}

type Edge = { seg: number; dir: 1 | -1; from: number; to: number; m: number }

/** Directed drive graph at block level: one edge per legal direction of each drivable segment. */
export function buildDriveGraph(ds: Dataset) {
  const out = new Map<number, Edge[]>()
  const add = (e: Edge) => {
    if (!out.has(e.from)) out.set(e.from, [])
    out.get(e.from)!.push(e)
  }
  for (const sg of ds.segments) {
    if (sg.oneway === null) continue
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

function dijkstra(g: DriveGraph, source: number) {
  const dist = new Map<number, number>([[source, 0]])
  const via = new Map<number, Edge>()
  const heap = new MinHeap<number>()
  heap.push(0, source)
  while (heap.size) {
    const [d, u] = heap.pop()!
    if (d > (dist.get(u) ?? Infinity)) continue
    for (const e of g.get(u) ?? []) {
      const nd = d + e.m
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd)
        via.set(e.to, e)
        heap.push(nd, e.to)
      }
    }
  }
  return { dist, via }
}

function pathTo(via: Map<number, Edge>, source: number, target: number): Edge[] {
  const path: Edge[] = []
  for (let n = target; n !== source;) {
    const e = via.get(n)
    if (!e) return []
    path.push(e)
    n = e.from
  }
  return path.reverse()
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
  p: Pick<RouteParams, 'startAt' | 'target' | 'minRunwayHours' | 'carCurbM' | 'includeRed'>,
) {
  type Scored = {
    face: BlockFace
    walk: WalkInfo
    next: Date | null
    runwayHours: number
    justSweptUntil?: Date
    stretch?: RouteStop['stretch']
  }
  const scored: Scored[] = []
  for (const face of ds.blockFaces) {
    const w = walk.get(face.id)
    if (!w || face.disqualified || face.usableM < p.carCurbM) continue
    if (w.zone === 'out' || (w.zone === 'red' && !p.includeRed)) continue

    // "Just Swept": cleaning in progress and ending within 20 minutes. Score runway from when it ends.
    const cleaningEnd = activeCleaningEnd(face.rules, p.startAt, cal)
    const justSwept =
      cleaningEnd && cleaningEnd.getTime() - p.startAt.getTime() <= 20 * 60_000 ? cleaningEnd : undefined
    const from = justSwept ?? p.startAt
    // Some rules (school-day no standing, loading zones) cover only part of a curb: score the best stretch.
    const st = bestStretch(face.rules, ds.segments[face.segment].lengthM, p.carCurbM, (rs) => {
      const t = nextTicketable(rs, from, cal)
      return t ? t.at.getTime() : Infinity
    })
    const t = nextTicketable(st.rules, from, cal)
    const runwayHours = t ? (t.at.getTime() - p.startAt.getTime()) / 3600_000 : Infinity
    if (runwayHours < p.minRunwayHours) continue
    const stretch = st.avoided.length ? { fromM: st.fromM, toM: st.toM, avoided: st.avoided } : undefined
    scored.push({ face, walk: w, next: t?.at ?? null, runwayHours, justSweptUntil: justSwept, stretch })
  }

  // Bucket key: meets target, else the New York day of the next ticket (later is better).
  const keyOf = (s: Scored) => {
    if (!s.next || (p.target && s.next >= p.target)) return 'top'
    return nyDay(s.next).key
  }
  const keys = [...new Set(scored.map(keyOf))].sort((a, b) => (a === 'top' ? -1 : b === 'top' ? 1 : b.localeCompare(a)))
  const buckets: Bucket[] = keys.map((k, i) => {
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
  return { scored, buckets, bucketOf }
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
  const { scored, buckets, bucketOf } = bucketFaces(ds, walk, cal, params)
  const info = new Map(scored.map((s) => [s.face.id, s]))

  // Pass order: Just Swept faces lead their zone; then bucket by bucket, Green → Yellow → Red.
  const zones: Zone[] = params.includeRed ? ['green', 'yellow', 'red'] : ['green', 'yellow']
  const passes: Set<string>[] = []
  for (const b of buckets) {
    for (const z of zones) {
      const inZone = scored.filter((s) => s.walk.zone === z && bucketOf.get(s.face.id) === b.index)
      const swept = inZone.filter((s) => s.justSweptUntil)
      if (b.index === 1 && swept.length) passes.push(new Set(swept.map((s) => s.face.id)))
      passes.push(new Set(inZone.filter((s) => !(b.index === 1 && s.justSweptUntil)).map((s) => s.face.id)))
    }
  }
  // Just Swept faces outside bucket 1 still go first in their zone of bucket 1's passes.
  const lateSwept = scored.filter((s) => s.justSweptUntil && bucketOf.get(s.face.id) !== 1)
  for (const s of lateSwept) {
    for (const pass of passes) pass.delete(s.face.id)
    const zi = zones.indexOf(s.walk.zone)
    passes.splice(zi, 0, new Set([s.face.id]))
  }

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

  const covered = new Set<string>()
  const stops: RouteStop[] = []
  const driven: Edge[] = []
  let totalM = 0
  let deadheadM = 0

  // The bucket each pass is looking for: a passed curb is worth checking if it's at least that good.
  const passBucket = new Map(passes.map((p) => [p, Math.min(...[...p].map((f) => bucketOf.get(f) ?? Infinity))]))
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
        justSweptUntil: s.justSweptUntil,
        atM: totalM + e.m / 2,
        edge: driven.length - 1,
        worthChecking: pass.has(f) || bucketOf.get(f)! <= (passBucket.get(pass) ?? Infinity),
        look: ds.segments[e.seg].oneway === 1 && !params.rightSidePreferred ? 'both' : 'right',
        stretch: s.stretch,
      })
    }
    totalM += e.m
    if (!useful) deadheadM += e.m
    at = e.to
  }

  for (const pass of passes) {
    if (totalM >= params.maxRouteM) break
    for (;;) {
      const remaining = [...pass].filter((f) => !covered.has(f))
      if (!remaining.length || totalM >= params.maxRouteM) break
      const { dist, via } = dijkstra(graph, at)
      let pick: Edge | null = null
      let pickScore = Infinity
      for (const f of remaining) {
        for (const e of coverers.get(f) ?? []) {
          const d = dist.get(e.from)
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
      for (const e of pathTo(via, at, pick.from)) drive(e, pass)
      drive(pick, pass)
    }
  }

  const polyline: LngLat[] = []
  for (const e of driven) {
    const ids = ds.segments[e.seg].nodes
    const pts = (e.dir === 1 ? ids : [...ids].reverse()).map((i) => ds.nodes[i])
    polyline.push(...(polyline.length ? pts.slice(1) : pts))
  }
  let startM = 0
  const path: DrivenBlock[] = driven.map((e) => {
    const b = { seg: e.seg, dir: e.dir, startM: Math.round(startM), m: Math.round(e.m) }
    startM += e.m
    return b
  })
  return { polyline, path, stops, buckets, totalM: Math.round(totalM), deadheadM: Math.round(deadheadM) }
}
