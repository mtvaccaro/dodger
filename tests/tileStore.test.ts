// DODGER-213: streets load wherever the user acts (a tap, a GPS fix, the map's view), not only around the car, home
// and Park Slope.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AREA_M, SPOT_M, TileStore, VIEW_MAX_TILES, viewTileKeys } from '../src/data/tileStore.ts'
import { haversineMeters, PARK_SLOPE_CENTER, type LngLat } from '../src/engine/geo.ts'
import { nearestFace } from '../src/engine/snap.ts'
import { splitIntoTiles, tileKeyOf, tileKeysInBox, tileKeysNear, TILE_M, type Coverage } from '../src/engine/tiles.ts'
import type { Dataset } from '../src/engine/types.ts'
import { parkSlopeData } from './parkSlopeData.ts'

// Everything within 6 km of Park Slope stands in for the city: bigger than LOAD_ALL_BYTES, so it loads as tiles.
const whole: Dataset = parkSlopeData(6000)
const tiles = splitIntoTiles(whole)
const coverage: Coverage = {
  version: 1,
  generatedAt: whole.generatedAt,
  tileM: TILE_M,
  boundary: whole.boundary,
  nodeCount: whole.nodes.length,
  segmentCount: whole.segments.length,
  tiles: [...tiles.keys()].map((key) => ({ key, file: `${key}.json`, bytes: 100_000 })),
}

/** A block side far from Park Slope: what a first-run phone in another neighborhood taps. */
const far: LngLat = (() => {
  for (const f of whole.blockFaces) {
    const sg = whole.segments[f.segment]
    const at = whole.nodes[sg.nodes[0]]
    const d = haversineMeters(at, PARK_SLOPE_CENTER)
    if (d > AREA_M + 1500 && d < 5000 && sg.oneway !== null) return at
  }
  throw new Error('no far block in the test data')
})()

let fetched: string[] = []
beforeEach(() => {
  fetched = []
  vi.stubGlobal('fetch', async (url: string) => {
    const name = url.split('/').at(-1)!
    fetched.push(name)
    if (name === 'coverage.json') return new Response(JSON.stringify(coverage))
    const t = tiles.get(name.replace('.json', ''))
    return t ? new Response(JSON.stringify(t)) : new Response('', { status: 404 })
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('TileStore', () => {
  it('opens with only a little around Park Slope when there is no car or home', async () => {
    const store = new TileStore()
    await store.ensure([])
    const want = new Set(tileKeysNear([PARK_SLOPE_CENTER], SPOT_M))
    const got = fetched.filter((f) => f !== 'coverage.json').map((f) => f.replace('.json', ''))
    expect(got.length).toBeGreaterThan(0)
    expect(got.every((k) => want.has(k))).toBe(true)
  })

  it('finds a block far from Park Slope on a fresh phone once its tiles are asked for', async () => {
    const store = new TileStore()
    const { ds: first } = await store.ensure([])
    // The bug: only Park Slope loaded, so a tap or GPS fix here found no block.
    expect(nearestFace(first, far)).toBeNull()
    expect(store.needsTiles(far)).toBe(true)

    const { ds, grew } = await store.ensure([], tileKeysNear([far], SPOT_M))
    expect(grew).toBe(true)
    expect(nearestFace(ds, far)).not.toBeNull()
    expect(store.needsTiles(far)).toBe(false)
    // Segment numbers stay the same as the whole city's, so a saved spot means the same block anywhere.
    const hit = nearestFace(ds, far)!
    expect(ds.segments[hit.face.segment]).toEqual(whole.segments[hit.face.segment])
  })

  it('fetches a spot quickly: a few tiles, not a route-sized area', async () => {
    const store = new TileStore()
    await store.ensure([])
    fetched = []
    await store.ensure([], tileKeysNear([far], SPOT_M))
    expect(fetched.length).toBeLessThanOrEqual(4)
    expect(fetched.length).toBeLessThan(tileKeysNear([far], AREA_M).length)
  })

  it('says nothing is pending where Dodger has no streets', async () => {
    const store = new TileStore()
    // Before coverage arrives, it can't tell yet.
    expect(store.needsTiles(far)).toBe(true)
    await store.ensure([])
    expect(store.needsTiles([-74.6, 41.2])).toBe(false)
  })

  it('loads the tiles in the map’s view', async () => {
    const store = new TileStore()
    await store.ensure([])
    const sw: LngLat = [far[0] - 0.01, far[1] - 0.01]
    const ne: LngLat = [far[0] + 0.01, far[1] + 0.01]
    const keys = viewTileKeys(sw, ne, 15)!
    expect(keys).toContain(tileKeyOf(far))
    const { ds } = await store.ensure([], keys)
    expect(nearestFace(ds, far)).not.toBeNull()
  })
})

describe('viewTileKeys', () => {
  it('covers the box', () => {
    const sw: LngLat = [-73.99, 40.66]
    const ne: LngLat = [-73.97, 40.68]
    const keys = tileKeysInBox(sw, ne)
    expect(keys).toContain(tileKeyOf(sw))
    expect(keys).toContain(tileKeyOf(ne))
    expect(keys).toContain(tileKeyOf([-73.98, 40.67]))
    expect(viewTileKeys(sw, ne, 15)).toEqual(keys)
  })

  it('waits while zoomed out too far to show blocks', () => {
    expect(viewTileKeys([-73.99, 40.66], [-73.97, 40.68], 12)).toBeNull()
    // A whole borough in view at a high zoom (a huge screen): too many tiles at once.
    const big = viewTileKeys([-74.05, 40.57], [-73.85, 40.74], 15)
    expect(big).toBeNull()
    expect(tileKeysInBox([-74.05, 40.57], [-73.85, 40.74]).length).toBeGreaterThan(VIEW_MAX_TILES)
  })
})
