// Splits a compiled dataset and its 3D scene into 1 km tiles plus a manifest (src/engine/tiles.ts has the format), so
// the app loads only the streets around the car and home. Runs at the end of `npm run build-data`, or on its own:
//   node scripts/build-data/tiles.ts [dataset.json] [scene.json] [out dir]
// Defaults: data/out/brooklyn.json and data/out/brooklyn-3d.json into public/data (coverage.json, tiles/, scene/).
//
// Files are named by their content, so a rebuild rewrites only the tiles that changed: an unchanged tile keeps its
// name and git sees no change. That relies on segment and node numbers staying put (stableIds.ts).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import type { LngLat } from '../../src/engine/geo.ts'
import {
  addTiles,
  emptyDataset,
  LOAD_ALL_BYTES,
  mergeScenes,
  splitIntoTiles,
  splitScene,
  TILE_M,
  tileKeysNear,
  withHoles,
  type Coverage,
  type Tile,
  type TileEntry,
} from '../../src/engine/tiles.ts'
import type { Dataset, Scene } from '../../src/engine/types.ts'
import { distToEdge, halfway } from './compile.ts'
import { EDGE_BUFFER_METERS, FIRST_AREA } from './config.ts'
import { pointInPolygon } from './geo.ts'

/** Middle of the first covered area, Park Slope and its neighbors. */
const FIRST_AREA_AT: LngLat = [-73.982, 40.675]

function writeAll<T>(items: [string, T][], dir: string, label: string): { entries: TileEntry[]; values: T[] } {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const entries: TileEntry[] = []
  const values: T[] = []
  let gz = 0
  let largest = 0
  for (const [key, value] of items.sort(([a], [b]) => (a < b ? -1 : 1))) {
    values.push(value)
    const json = JSON.stringify(value)
    const file = `${key}-${createHash('sha256').update(json).digest('hex').slice(0, 8)}.json`
    writeFileSync(join(dir, file), json)
    const z = gzipSync(json).length
    gz += z
    largest = Math.max(largest, z)
    entries.push({ key, file, bytes: json.length })
  }
  console.log(
    `wrote ${entries.length} ${label} tiles to ${dir}: ${(gz / 1024).toFixed(0)} KB gzipped in all, largest ${(largest / 1024).toFixed(0)} KB`,
  )
  return { entries, values }
}

export function writeTiles(ds: Dataset, outDir: string, scene?: Scene, moved?: Record<string, string>): Coverage {
  const tileDir = join(outDir, 'tiles')
  const { entries, values } = writeAll([...splitIntoTiles(ds)], tileDir, 'street')
  const cov: Coverage = {
    version: 1,
    generatedAt: ds.generatedAt,
    tileM: TILE_M,
    boundary: ds.boundary,
    nodeCount: ds.nodes.length,
    segmentCount: ds.segments.length,
    tiles: entries,
  }
  if (entries.reduce((t, e) => t + e.bytes, 0) <= LOAD_ALL_BYTES) {
    const json = JSON.stringify(values)
    cov.bundle = `all-${createHash('sha256').update(json).digest('hex').slice(0, 8)}.json`
    writeFileSync(join(tileDir, cov.bundle), json)
  }
  if (moved && Object.keys(moved).length) cov.moved = moved
  if (scene) cov.scene = writeAll([...splitScene(ds, scene)], join(outDir, 'scene'), 'scene').entries
  writeFileSync(join(outDir, 'coverage.json'), JSON.stringify(cov))
  return cov
}

const PUBLIC_DATA = fileURLToPath(new URL('../../public/data/', import.meta.url))

/**
 * The dataset the app would load from the tiles on disk: every tile, or only those within `radiusM` of `near`. For
 * scripts, checks and tests; the whole borough takes a few seconds to read.
 */
export function readTiles(opts: { dir?: string; near?: LngLat[]; radiusM?: number } = {}): Dataset {
  const dir = opts.dir ?? PUBLIC_DATA
  const cov = JSON.parse(readFileSync(join(dir, 'coverage.json'), 'utf8')) as Coverage
  const keys = opts.near ? new Set(tileKeysNear(opts.near, opts.radiusM ?? 2500)) : null
  const ds = emptyDataset(cov)
  addTiles(
    ds,
    cov.tiles
      .filter((e) => !keys || keys.has(e.key))
      .map((e) => JSON.parse(readFileSync(join(dir, 'tiles', e.file), 'utf8')) as Tile),
  )
  return ds
}

/**
 * The block sides of the first covered area (Park Slope and its neighbors, FIRST_AREA), by the rule the build used
 * for it: the block's midpoint inside, or on an edge street. For the landing page graphics, which stay that size.
 */
export function readFirstArea(): Dataset {
  const ds = readTiles({ near: [FIRST_AREA_AT], radiusM: 3500 })
  const near = (p: LngLat) => distToEdge(p, FIRST_AREA) <= EDGE_BUFFER_METERS
  ds.blockFaces = ds.blockFaces.filter((f) => {
    const pts = ds.segments[f.segment].nodes.map((n) => ds.nodes[n])
    const mid = halfway(pts)
    return pointInPolygon(mid, FIRST_AREA) || (near(mid) && [pts[0], pts.at(-1)!].every(near))
  })
  return ds
}

/** The 3D scene from the tiles on disk, like readTiles. */
export function readScene(opts: { dir?: string; near?: LngLat[]; radiusM?: number } = {}): Scene {
  const dir = opts.dir ?? PUBLIC_DATA
  const cov = JSON.parse(readFileSync(join(dir, 'coverage.json'), 'utf8')) as Coverage
  const keys = opts.near ? new Set(tileKeysNear(opts.near, opts.radiusM ?? 2500)) : null
  return mergeScenes(
    (cov.scene ?? [])
      .filter((e) => !keys || keys.has(e.key))
      .map((e) => JSON.parse(readFileSync(join(dir, 'scene', e.file), 'utf8')) as Scene),
  )
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const src = process.argv[2] ?? fileURLToPath(new URL('../../data/out/brooklyn.json', import.meta.url))
  const sceneSrc = process.argv[3] ?? fileURLToPath(new URL('../../data/out/brooklyn-3d.json', import.meta.url))
  const out = process.argv[4] ?? PUBLIC_DATA
  writeTiles(
    withHoles(JSON.parse(readFileSync(src, 'utf8')) as Dataset),
    out,
    existsSync(sceneSrc) ? (JSON.parse(readFileSync(sceneSrc, 'utf8')) as Scene) : undefined,
  )
}
