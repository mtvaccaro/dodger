import type { LngLat } from './geo.ts'
import type { BlockFace, Dataset, Segment } from './types.ts'

/**
 * The dataset ships as 1 km square tiles on one fixed citywide grid, so the app loads only the streets around the car
 * and home. Segment and node numbers are the same in every tile and every load: a tile fills its own slots of
 * full-size arrays, and slots for tiles not loaded stay empty. Saved spots and routes name blocks by segment number
 * (`${segment}${side}`, `DrivenBlock.seg`), so they mean the same block whatever is loaded. Code that walks
 * `ds.segments` or `ds.nodes` must skip the empty slots (`forEach` and `map` do; `for…of` doesn't).
 */

export const TILE_M = 1000
/**
 * While every tile together is this small (Park Slope is about 2.8 MB), the app loads them all, from one bundle file:
 * one request instead of dozens, as fast as the single file it replaced.
 */
export const LOAD_ALL_BYTES = 4 * 1024 * 1024
/** Southwest corner of the grid, past Tottenville, so every NYC tile has a non-negative x and y. */
const ORIGIN: LngLat = [-74.27, 40.49]
/** Meters per degree at NYC's latitude, the same flat approximation the app uses elsewhere. */
const KX = 84_300
const KY = 110_540

/** A tile: its segments, the coordinates of every node they use, and their block-faces. */
export type Tile = {
  version: 1
  key: string
  /** [node number, lng, lat] */
  nodes: [number, number, number][]
  segments: Segment[]
  blockFaces: BlockFace[]
}

export type TileEntry = {
  key: string
  /** File name under data/tiles/, with a content hash so a rebuild changes only the files that changed. */
  file: string
  /** Uncompressed size. */
  bytes: number
}

/** data/coverage.json: what tiles exist and how big the full arrays are. */
export type Coverage = {
  version: 1
  generatedAt: string
  tileM: number
  boundary: LngLat[]
  nodeCount: number
  segmentCount: number
  tiles: TileEntry[]
  /** Every tile in one file (a Tile[]), written while the coverage is under LOAD_ALL_BYTES. */
  bundle?: string
}

export function tileXY(p: LngLat): [number, number] {
  return [Math.floor(((p[0] - ORIGIN[0]) * KX) / TILE_M), Math.floor(((p[1] - ORIGIN[1]) * KY) / TILE_M)]
}

export const tileKey = (x: number, y: number) => `${x}_${y}`
export const tileKeyOf = (p: LngLat) => tileKey(...tileXY(p))

/** Keys of every tile that comes within `radiusM` of any of the points, whether or not it exists. */
export function tileKeysNear(points: LngLat[], radiusM: number): string[] {
  const keys = new Set<string>()
  for (const p of points) {
    const px = (p[0] - ORIGIN[0]) * KX
    const py = (p[1] - ORIGIN[1]) * KY
    const [x0, y0] = [Math.floor((px - radiusM) / TILE_M), Math.floor((py - radiusM) / TILE_M)]
    const [x1, y1] = [Math.floor((px + radiusM) / TILE_M), Math.floor((py + radiusM) / TILE_M)]
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        // Distance from the point to the nearest spot of the tile's square.
        const dx = Math.max(x * TILE_M - px, 0, px - (x + 1) * TILE_M)
        const dy = Math.max(y * TILE_M - py, 0, py - (y + 1) * TILE_M)
        if (dx * dx + dy * dy <= radiusM * radiusM) keys.add(tileKey(x, y))
      }
  }
  return [...keys].sort()
}

/** The tile a segment belongs to: where the midpoint between its two ends falls. */
function segmentTile(ds: Dataset, sg: Segment): string {
  const a = ds.nodes[sg.nodes[0]]
  const b = ds.nodes[sg.nodes.at(-1)!]
  return tileKeyOf([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
}

/** Split a whole dataset into tiles. Nodes no segment uses go to the tile they sit in, so nothing is lost. */
export function splitIntoTiles(ds: Dataset): Map<string, Tile> {
  const tiles = new Map<string, Tile>()
  const tileFor = (key: string) => {
    let t = tiles.get(key)
    if (!t) tiles.set(key, (t = { version: 1, key, nodes: [], segments: [], blockFaces: [] }))
    return t
  }
  const nodeSets = new Map<string, Set<number>>()
  const used = new Set<number>()
  const segKey: string[] = []
  ds.segments.forEach((sg, i) => {
    const key = segmentTile(ds, sg)
    segKey[i] = key
    tileFor(key).segments.push(sg)
    let set = nodeSets.get(key)
    if (!set) nodeSets.set(key, (set = new Set()))
    for (const n of sg.nodes) {
      set.add(n)
      used.add(n)
    }
  })
  ds.nodes.forEach((p, n) => {
    if (used.has(n)) return
    const key = tileKeyOf(p)
    let set = nodeSets.get(key)
    if (!set) nodeSets.set(key, (set = new Set()))
    set.add(n)
    tileFor(key)
  })
  for (const f of ds.blockFaces) tileFor(segKey[f.segment]).blockFaces.push(f)
  for (const [key, set] of nodeSets)
    tileFor(key).nodes = [...set].sort((a, b) => a - b).map((n) => [n, ds.nodes[n][0], ds.nodes[n][1]])
  return tiles
}

/** An empty dataset with full-size arrays, ready for tiles. */
export function emptyDataset(cov: Coverage): Dataset {
  return {
    version: 1,
    generatedAt: cov.generatedAt,
    boundary: cov.boundary,
    nodes: new Array(cov.nodeCount),
    segments: new Array(cov.segmentCount),
    blockFaces: [],
  }
}

const sideRank = (f: BlockFace) => f.segment * 2 + (f.side === 'L' ? 0 : 1)

/**
 * Put tiles into a dataset, in place. Block-faces stay in segment order, as in the whole-borough file, so the router
 * meets them in the same order whichever tiles are loaded.
 */
export function addTiles(ds: Dataset, tiles: Tile[]): void {
  for (const t of tiles) {
    for (const [n, lng, lat] of t.nodes) ds.nodes[n] ??= [lng, lat]
    for (const sg of t.segments) ds.segments[sg.id] = sg
    for (const f of t.blockFaces) ds.blockFaces.push(f)
  }
  ds.blockFaces.sort((a, b) => sideRank(a) - sideRank(b))
}

/** A new dataset object over the same tiles, so React sees the change after more tiles were added. */
export function shallowCopy(ds: Dataset): Dataset {
  return { ...ds, nodes: ds.nodes.slice(), segments: ds.segments.slice(), blockFaces: ds.blockFaces.slice() }
}

/**
 * The whole-file dataset (public/data/parkslope.json) has null where a segment number isn't in use; tiles just leave
 * it out. Make those slots holes again, so `forEach` and `map` skip them as they do in a dataset built from tiles.
 */
export function withHoles(ds: Dataset): Dataset {
  ds.segments.forEach((sg, i) => {
    if (sg === null) delete ds.segments[i]
  })
  return ds
}
