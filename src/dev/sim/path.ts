import { haversineMeters, type LngLat } from '../../engine/geo.ts'
import { bearing } from '../../engine/line.ts'
import type { Dataset } from '../../engine/types.ts'

/** Line geometry for the drive simulator: distances along a line, and wrong turns on the real street grid. */

export function cumulative(line: LngLat[]): number[] {
  const out = [0]
  for (let i = 1; i < line.length; i++) out.push(out[i - 1] + haversineMeters(line[i - 1], line[i]))
  return out
}

export function pointAt(line: LngLat[], cum: number[], m: number): LngLat {
  let i = 1
  while (i < line.length - 1 && cum[i] < m) i++
  const span = cum[i] - cum[i - 1] || 1
  const t = Math.min(1, Math.max(0, (m - cum[i - 1]) / span))
  return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]
}

/** Which way the line heads at `m`, in degrees from north. */
export function headingAt(line: LngLat[], cum: number[], m: number): number {
  const total = cum.at(-1) ?? 0
  const a = pointAt(line, cum, Math.max(0, Math.min(total - 1, m)))
  const b = pointAt(line, cum, Math.min(total, Math.max(1, m + 1)))
  return bearing(a, b)
}

const KX = 84_300
const KY = 110_540

/** Distance along the line of the point nearest to p, and how far p is from it (first match wins on repeats). */
export function nearestAlong(line: LngLat[], cum: number[], p: LngLat): { along: number; off: number } {
  let best = Infinity
  let along = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const dx = (b[0] - a[0]) * KX
    const dy = (b[1] - a[1]) * KY
    const len2 = dx * dx + dy * dy || 1
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * KX * dx + (p[1] - a[1]) * KY * dy) / len2))
    const d = Math.hypot((p[0] - a[0]) * KX - t * dx, (p[1] - a[1]) * KY - t * dy)
    if (d < best - 1) {
      best = d
      along = cum[i - 1] + t * Math.sqrt(len2)
    }
  }
  return { along, off: best }
}

type Edge = { to: number; pts: LngLat[] }

const graphs = new WeakMap<Dataset, Map<number, Edge[]>>()

/** Drivable streets as a graph between intersections, each edge with its geometry in driving order. */
function streetGraph(ds: Dataset): Map<number, Edge[]> {
  const cached = graphs.get(ds)
  if (cached) return cached
  const out = new Map<number, Edge[]>()
  graphs.set(ds, out)
  const add = (from: number, e: Edge) => (out.get(from) ?? out.set(from, []).get(from)!).push(e)
  for (const s of ds.segments) {
    // Segments are stored by id, so the array has gaps.
    if (!s || s.oneway == null || s.nodes.length < 2) continue
    const pts = s.nodes.map((n) => ds.nodes[n])
    const a = s.nodes[0]
    const b = s.nodes.at(-1)!
    if (s.oneway !== -1) add(a, { to: b, pts })
    if (s.oneway !== 1) add(b, { to: a, pts: [...pts].reverse() })
  }
  return out
}

/** Signed turn from heading `from` to `to`: negative is left, positive right, in degrees. */
const signedTurn = (from: number, to: number) => ((to - from + 540) % 360) - 180
const turn = (from: number, to: number) => Math.abs(signedTurn(from, to))

/**
 * A wrong turn: drive the route to the next intersection, turn off it onto another street, then keep going as
 * straight as the streets allow, away from the route, for about `lengthM`. Null when no intersection is near ahead.
 */
export function wrongTurn(ds: Dataset, line: LngLat[], along: number, lengthM: number): LngLat[] | null {
  const cum = cumulative(line)
  const total = cum.at(-1)!
  const graph = streetGraph(ds)
  // Intersections near the route ahead, by how far along it they are.
  const here = pointAt(line, cum, along)
  const nodeIds = [...graph.keys()].filter((n) => haversineMeters(ds.nodes[n], here) < 450)
  let at: { node: number; m: number } | null = null
  for (let m = along + 15; m < Math.min(total - 10, along + 400) && !at; m += 4) {
    const p = pointAt(line, cum, m)
    for (const n of nodeIds) {
      if ((graph.get(n)?.length ?? 0) < 2) continue
      if (haversineMeters(ds.nodes[n], p) < 6) {
        at = { node: n, m }
        break
      }
    }
  }
  if (!at) return null
  const routeOut = headingAt(line, cum, at.m + 8)
  const arrive = headingAt(line, cum, at.m - 8)
  const onRoute = (p: LngLat) => nearestAlong(line, cum, p).off < 15
  // Off the route: not the way the route goes on, and not a U-turn.
  const exits = (graph.get(at.node) ?? []).filter((e) => {
    const h = bearing(e.pts[0], e.pts[1])
    return turn(h, routeOut) > 40 && turn(h, (arrive + 180) % 360) > 40
  })
  // Rather a street that leaves the route than one that runs alongside it.
  exits.sort((x, y) => Number(onRoute(x.pts.at(-1)!)) - Number(onRoute(y.pts.at(-1)!)))
  const first = exits[0]
  if (!first) return null
  const path: LngLat[] = [pointAt(line, cum, along)]
  for (let i = 0; i < line.length; i++) if (cum[i] > along && cum[i] < at.m) path.push(line[i])
  path.push(ds.nodes[at.node])
  let edge: Edge = first
  let driven = 0
  const seen = new Set([at.node])
  while (driven < lengthM) {
    for (const p of edge.pts.slice(1)) {
      driven += haversineMeters(path.at(-1)!, p)
      path.push(p)
    }
    seen.add(edge.to)
    const h = bearing(edge.pts.at(-2)!, edge.pts.at(-1)!)
    const next = (graph.get(edge.to) ?? [])
      .filter((e) => !seen.has(e.to))
      .map((e) => ({ e, cost: turn(h, bearing(e.pts[0], e.pts[1])) + (onRoute(e.pts.at(-1)!) ? 120 : 0) }))
      .filter((x) => x.cost < 150)
      .sort((a, b) => a.cost - b.cost)[0]
    if (!next) break
    edge = next.e
  }
  return path
}

export type Steer = 'left' | 'straight' | 'right'

/** The edge the car is on: geometry passing within 25 m, heading its way when the heading is known. */
function edgeUnder(ds: Dataset, p: LngLat, heading: number | null): { edge: Edge; i: number } | null {
  let best: { edge: Edge; i: number; d: number } | null = null
  for (const edges of streetGraph(ds).values())
    for (const e of edges)
      for (let i = 1; i < e.pts.length; i++) {
        const a = e.pts[i - 1]
        const b = e.pts[i]
        if (Math.abs(a[1] - p[1]) > 0.002 && Math.abs(b[1] - p[1]) > 0.002) continue
        const near = nearestAlong([a, b], cumulative([a, b]), p)
        if (near.off > 25) continue
        if (heading != null && haversineMeters(a, b) > 1 && turn(heading, bearing(a, b)) > 60) continue
        if (!best || near.off < best.d) best = { edge: e, i, d: near.off }
      }
  return best && { edge: best.edge, i: best.i }
}

/** At the end of `edge`, the street to take for this steer; null at a dead end or when there's no such turn. */
function nextEdge(ds: Dataset, edge: Edge, steer: Steer): Edge | null {
  const h = bearing(edge.pts.at(-2)!, edge.pts.at(-1)!)
  const back = edge.pts.at(-2)!
  const options = (streetGraph(ds).get(edge.to) ?? [])
    .filter((e) => !(haversineMeters(e.pts[1], back) < 1))
    .map((e) => ({ e, t: signedTurn(h, bearing(e.pts[0], e.pts[1])) }))
  const want = steer === 'left' ? -90 : steer === 'right' ? 90 : 0
  const fits = options.filter((o) =>
    steer === 'straight' ? Math.abs(o.t) < 50 : Math.sign(o.t) === Math.sign(want) && Math.abs(o.t) > 30,
  )
  fits.sort((a, b) => Math.abs(a.t - want) - Math.abs(b.t - want))
  return fits[0]?.e ?? null
}

/**
 * Driving by hand: the rest of the street the car is on, then the next block, turning at the corner as steered.
 * Null when the car isn't on a drivable street. `turned` says whether the steer could be taken.
 */
export function cruise(
  ds: Dataset,
  p: LngLat,
  heading: number | null,
  steer: Steer,
): { path: LngLat[]; turned: boolean } | null {
  const under = edgeUnder(ds, p, heading) ?? edgeUnder(ds, p, null)
  if (!under) return null
  const path: LngLat[] = [p, ...under.edge.pts.slice(under.i)]
  let next = nextEdge(ds, under.edge, steer)
  const turned = !!next
  next ??= nextEdge(ds, under.edge, 'straight')
  if (next) path.push(...next.pts.slice(1))
  return { path, turned }
}

/** The shortest drive on the streets from `from` to `to` (one-way streets respected); null when there's none. */
export function pathTo(ds: Dataset, from: LngLat, to: LngLat): LngLat[] | null {
  const graph = streetGraph(ds)
  const nearest = (q: LngLat) => {
    let best = -1
    let bd = Infinity
    for (const n of graph.keys()) {
      const d = haversineMeters(ds.nodes[n], q)
      if (d < bd) {
        bd = d
        best = n
      }
    }
    return best
  }
  const a = nearest(from)
  const b = nearest(to)
  if (a < 0 || b < 0) return null
  // Dijkstra with a plain array queue: a few thousand intersections around a drive.
  const dist = new Map<number, number>([[a, 0]])
  const prev = new Map<number, { from: number; edge: Edge }>()
  const open = new Set([a])
  const done = new Set<number>()
  const lengths = new WeakMap<Edge, number>()
  const len = (e: Edge) => lengths.get(e) ?? (lengths.set(e, cumulative(e.pts).at(-1)!), lengths.get(e)!)
  while (open.size) {
    let u = -1
    let ud = Infinity
    for (const n of open)
      if (dist.get(n)! < ud) {
        ud = dist.get(n)!
        u = n
      }
    open.delete(u)
    if (u === b) break
    done.add(u)
    if (ud > 8000) break
    for (const e of graph.get(u) ?? []) {
      if (done.has(e.to)) continue
      const nd = ud + len(e)
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd)
        prev.set(e.to, { from: u, edge: e })
        open.add(e.to)
      }
    }
  }
  if (!prev.has(b) && a !== b) return null
  const edges: Edge[] = []
  for (let n = b; n !== a; n = prev.get(n)!.from) edges.unshift(prev.get(n)!.edge)
  const out: LngLat[] = [from, ds.nodes[a]]
  for (const e of edges) out.push(...e.pts.slice(1))
  out.push(to)
  return out
}
