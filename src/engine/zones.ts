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
    if (!sg) continue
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

/** Walks longer than this aren't worked out street by street; see `computeWalkZones`. */
export const WALK_CUTOFF_MIN = 60

/** Walking meters from `source` to every node, up to `maxM`. Unreached nodes, and any farther, are Infinity. */
export function walkDistances(g: WalkGraph, source: number, maxM = Infinity): Float64Array {
  const dist = new Float64Array(g.adj.length).fill(Infinity)
  dist[source] = 0
  const heap = new MinHeap<number>()
  heap.push(0, source)
  while (heap.size) {
    const [d, u] = heap.pop()!
    if (d > dist[u]) continue
    if (d > maxM) break
    for (const { to, m } of g.adj[u]) {
      const nd = d + m
      if (nd < dist[to] && nd <= maxM) {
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
 * `minutes` is the real walk; `zone` comes from it too; painted "never" is out, and painted "always" is never out (red at worst). `effort` is the walk as scores see it,
 * which is the real walk too: painting a block "always" lets the route include it, but a far block still scores as far.
 */
export type WalkInfo = { minutes: number; zone: Zone; effort: number; paint?: BlockPaint }

/** Walk time and zone for every block-face, from a home pin. */
export function computeWalkZones(
  ds: Dataset,
  home: LngLat,
  limits: ZoneLimits,
  graph = buildWalkGraph(ds),
  painted: PaintedBlocks = {},
) {
  const dist = walkDistances(graph, nearestNode(ds, home), WALK_CUTOFF_MIN * WALK_M_PER_MIN)
  const out = new Map<string, WalkInfo>()
  for (const f of ds.blockFaces) {
    let minutes = faceWalkMinutes(ds, f, dist)
    // Past the cutoff, or on streets the loaded tiles don't connect to home: a third over the straight line.
    if (!Number.isFinite(minutes)) {
      const sg = ds.segments[f.segment]
      const mid = ds.nodes[sg.nodes[sg.nodes.length >> 1]]
      minutes = Math.max(WALK_CUTOFF_MIN, (haversineMeters(home, mid) * 1.3) / WALK_M_PER_MIN)
    }
    const paint = painted[f.segment]
    // "Always" keeps the block in the search but at its real distance: beyond red it searches with red.
    if (paint === 'always') {
      const zone = zoneFor(minutes, limits)
      out.set(f.id, { minutes, zone: zone === 'out' ? 'red' : zone, effort: minutes, paint })
    } else if (paint === 'never') out.set(f.id, { minutes, zone: 'out', effort: minutes, paint })
    else out.set(f.id, { minutes, zone: zoneFor(minutes, limits), effort: minutes })
  }
  return out
}

/** The walk question's answers, in minutes to the edge of green. */
export const WALK_CHOICES = [5, 10, 15] as const
/** One walk answer sets all three rings: yellow 4 minutes past green, red 9 (5 gives the default 5, 9, 14). */
export const zonesForWalk = (green: number): ZoneLimits => ({ green, yellow: green + 4, red: green + 9 })
/** Which walk answer these rings came from, or null for rings sized by hand. */
export function walkChoice(z: ZoneLimits): number | null {
  return WALK_CHOICES.find((g) => z.green === g && z.yellow === g + 4 && z.red === g + 9) ?? null
}
