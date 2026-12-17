import { haversineMeters, type LngLat } from './geo.ts'
import { MinHeap } from './heap.ts'
import type { BlockFace, Dataset } from './types.ts'

export const WALK_M_PER_MIN = 78 // about 1.3 m/s

export type ZoneLimits = { green: number; yellow: number; red: number }
export const DEFAULT_ZONES: ZoneLimits = { green: 5, yellow: 9, red: 14 }

export type Zone = 'green' | 'yellow' | 'red' | 'out'

/** Undirected walking graph over every street and footway, node by node. */
export type WalkGraph = { adj: { to: number; m: number }[][] }

export function buildWalkGraph(ds: Dataset): WalkGraph {
  const adj: { to: number; m: number }[][] = ds.nodes.map(() => [])
  for (const sg of ds.segments) {
    for (let i = 1; i < sg.nodes.length; i++) {
      const a = sg.nodes[i - 1]
      const b = sg.nodes[i]
      const m = haversineMeters(ds.nodes[a], ds.nodes[b])
      adj[a].push({ to: b, m })
      adj[b].push({ to: a, m })
    }
  }
  return { adj }
}

/** Index of the dataset node closest to a point, optionally limited to some nodes. */
export function nearestNode(ds: Dataset, p: LngLat, allowed?: (i: number) => boolean): number {
  let best = -1
  let bestD = Infinity
  ds.nodes.forEach((q, i) => {
    if (allowed && !allowed(i)) return
    const d = haversineMeters(p, q)
    if (d < bestD) {
      bestD = d
      best = i
    }
  })
  return best
}

/** Walking meters from `source` to every node. Unreached nodes are Infinity. */
export function walkDistances(g: WalkGraph, source: number): Float64Array {
  const dist = new Float64Array(g.adj.length).fill(Infinity)
  dist[source] = 0
  const heap = new MinHeap<number>()
  heap.push(0, source)
  while (heap.size) {
    const [d, u] = heap.pop()!
    if (d > dist[u]) continue
    for (const { to, m } of g.adj[u]) {
      const nd = d + m
      if (nd < dist[to]) {
        dist[to] = nd
        heap.push(nd, to)
      }
    }
  }
  return dist
}

/** Minutes to walk from home to the middle of a block-face. */
export function faceWalkMinutes(ds: Dataset, face: BlockFace, dist: Float64Array): number {
  const sg = ds.segments[face.segment]
  const a = dist[sg.nodes[0]]
  const b = dist[sg.nodes.at(-1)!]
  return (Math.min(a, b) + sg.lengthM / 2) / WALK_M_PER_MIN
}

export function zoneFor(minutes: number, limits: ZoneLimits): Zone {
  if (minutes <= limits.green) return 'green'
  if (minutes <= limits.yellow) return 'yellow'
  if (minutes <= limits.red) return 'red'
  return 'out'
}

/** A block painted by hand: always fine to park on, or never, whatever the walk. */
export type BlockPaint = 'always' | 'never'
/** Painted blocks by street segment id; both curbs of a block take its paint. */
export type PaintedBlocks = Record<number, BlockPaint>

/**
 * A starting point before you paint anything: the busy truck avenues are out, and Prospect Park West (park on one side,
 * no driveways, low turnover) is always fine. Yours to repaint.
 */
const SUGGESTED: Record<string, BlockPaint> = {
  '4th Avenue': 'never',
  'Flatbush Avenue': 'never',
  'Prospect Park West': 'always',
}
export function suggestedPaint(ds: Dataset): PaintedBlocks {
  const out: PaintedBlocks = {}
  ds.segments.forEach((sg, i) => {
    const p = SUGGESTED[sg.name]
    if (p) out[i] = p
  })
  return out
}
/** Your painting, or the suggested one if you've never painted. */
export const resolvePaint = (ds: Dataset, painted: PaintedBlocks | null | undefined): PaintedBlocks =>
  painted ?? suggestedPaint(ds)

/**
 * `minutes` is the real walk; `zone` comes from it unless the block is painted. `effort` is the walk as scores should
 * see it: a block painted "always" scores as if it were inside green.
 */
export type WalkInfo = { minutes: number; zone: Zone; effort: number; paint?: BlockPaint }

/** Walk time and zone for every block-face, from a home pin. */
export function computeWalkZones(
  ds: Dataset,
  home: LngLat,
  limits: ZoneLimits,
  graph = buildWalkGraph(ds),
  painted: PaintedBlocks | null = {},
) {
  painted = resolvePaint(ds, painted)
  const dist = walkDistances(graph, nearestNode(ds, home))
  const out = new Map<string, WalkInfo>()
  for (const f of ds.blockFaces) {
    const minutes = faceWalkMinutes(ds, f, dist)
    const paint = painted[f.segment]
    if (paint === 'always') out.set(f.id, { minutes, zone: 'green', effort: Math.min(minutes, limits.green), paint })
    else if (paint === 'never') out.set(f.id, { minutes, zone: 'out', effort: minutes, paint })
    else out.set(f.id, { minutes, zone: zoneFor(minutes, limits), effort: minutes })
  }
  return out
}
