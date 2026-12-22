// Splits a compiled dataset into 1 km tiles plus a manifest (src/engine/tiles.ts has the format), so the app loads
// only the streets around the car and home. Runs at the end of `npm run build-data`, or on its own:
//   node scripts/build-data/tiles.ts [dataset.json] [out dir]
// Defaults: public/data/parkslope.json into public/data (coverage.json and tiles/).
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { LOAD_ALL_BYTES, splitIntoTiles, withHoles, TILE_M, type Coverage, type Tile, type TileEntry } from '../../src/engine/tiles.ts'
import type { Dataset } from '../../src/engine/types.ts'

export function writeTiles(ds: Dataset, outDir: string): Coverage {
  const tileDir = join(outDir, 'tiles')
  rmSync(tileDir, { recursive: true, force: true })
  mkdirSync(tileDir, { recursive: true })
  const entries: TileEntry[] = []
  let gz = 0
  let largest = 0
  const all: Tile[] = []
  for (const [key, tile] of [...splitIntoTiles(ds)].sort(([a], [b]) => (a < b ? -1 : 1))) {
    all.push(tile)
    const json = JSON.stringify(tile)
    const hash = createHash('sha256').update(json).digest('hex').slice(0, 8)
    const file = `${key}-${hash}.json`
    writeFileSync(join(tileDir, file), json)
    const z = gzipSync(json).length
    gz += z
    largest = Math.max(largest, z)
    entries.push({ key, file, bytes: json.length })
  }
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
    const json = JSON.stringify(all)
    cov.bundle = `all-${createHash('sha256').update(json).digest('hex').slice(0, 8)}.json`
    writeFileSync(join(tileDir, cov.bundle), json)
  }
  writeFileSync(join(outDir, 'coverage.json'), JSON.stringify(cov))
  console.log(
    `wrote ${entries.length} tiles to ${tileDir}: ${(gz / 1024).toFixed(0)} KB gzipped in all, largest ${(largest / 1024).toFixed(0)} KB`,
  )
  return cov
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const src = process.argv[2] ?? fileURLToPath(new URL('../../public/data/parkslope.json', import.meta.url))
  const out = process.argv[3] ?? fileURLToPath(new URL('../../public/data/', import.meta.url))
  writeTiles(withHoles(JSON.parse(readFileSync(src, 'utf8')) as Dataset), out)
}
