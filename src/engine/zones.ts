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

export type WalkInfo = { minutes: number; zone: Zone }

/** Walk time and zone for every block-face, from a home pin. */
export function computeWalkZones(ds: Dataset, home: LngLat, limits: ZoneLimits, graph = buildWalkGraph(ds)) {
  const dist = walkDistances(graph, nearestNode(ds, home))
  const out = new Map<string, WalkInfo>()
  for (const f of ds.blockFaces) {
    const minutes = faceWalkMinutes(ds, f, dist)
    out.set(f.id, { minutes, zone: zoneFor(minutes, limits) })
  }
  return out
}
