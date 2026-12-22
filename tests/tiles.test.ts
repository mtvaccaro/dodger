import { describe, expect, it } from 'vitest'
import {
  addTiles,
  emptyDataset,
  splitIntoTiles,
  tileKeyOf,
  tileKeysNear,
  TILE_M,
  type Coverage,
  type Tile,
} from '../src/engine/tiles.ts'
import { buildDriveGraph, DEFAULT_ROUTE, planRoute } from '../src/engine/router.ts'
import { buildWalkGraph, computeWalkZones, DEFAULT_ZONES } from '../src/engine/zones.ts'
import { Calendar } from '../src/engine/calendar.ts'
import type { LngLat } from '../src/engine/geo.ts'
import type { Dataset } from '../src/engine/types.ts'
import { parkSlopeData } from './parkSlopeData.ts'

// Everything within 5 km of Park Slope stands in for the whole borough: big enough that a 2.5 km load is a part of it.
const whole: Dataset = parkSlopeData(5000)
const tiles = splitIntoTiles(whole)
const coverage: Coverage = {
  version: 1,
  generatedAt: whole.generatedAt,
  tileM: TILE_M,
  boundary: whole.boundary,
  nodeCount: whole.nodes.length,
  segmentCount: whole.segments.length,
  tiles: [...tiles.keys()].map((key) => ({ key, file: `${key}.json`, bytes: 0 })),
}
const merged = (keys: string[]) => {
  const ds = emptyDataset(coverage)
  // JSON round trip, as the app gets them.
  addTiles(
    ds,
    keys.flatMap((k) => (tiles.has(k) ? [JSON.parse(JSON.stringify(tiles.get(k))) as Tile] : [])),
  )
  return ds
}

const HOME: LngLat = [-73.9776, 40.6728] // Park Slope, near 7th Ave and Union
const CAR: LngLat = [-73.9817, 40.6694]

describe('tiles', () => {
  it('puts every segment in exactly one tile', () => {
    const ids = [...tiles.values()].flatMap((t) => t.segments.map((s) => s.id))
    const count = whole.segments.filter(Boolean).length
    expect(ids.length).toBe(count)
    expect(new Set(ids).size).toBe(count)
  })

  it('merging every tile gives back the whole dataset', () => {
    const ds = merged([...tiles.keys()])
    expect(ds.nodes).toEqual(whole.nodes)
    expect(ds.segments).toEqual(whole.segments)
    expect(ds.blockFaces).toEqual(whole.blockFaces)
  })

  it('keeps segment numbers when only some tiles load', () => {
    const ds = merged(tileKeysNear([HOME], 600))
    const loaded = ds.segments.filter(Boolean)
    expect(loaded.length).toBeGreaterThan(100)
    expect(loaded.length).toBeLessThan(whole.segments.length)
    for (const sg of loaded) expect(sg).toEqual(whole.segments[sg.id])
    for (const f of ds.blockFaces) expect(ds.segments[f.segment]).toBeDefined()
  })

  it('finds the tiles a disc touches', () => {
    const keys = tileKeysNear([HOME], 2500)
    expect(keys).toContain(tileKeyOf(HOME))
    // A 2.5 km disc touches a 6x6 square of tiles, less its corners.
    expect(keys.length).toBeGreaterThanOrEqual(21)
    expect(keys.length).toBeLessThanOrEqual(36)
    expect(tileKeysNear([HOME], 1)).toEqual([tileKeyOf(HOME)])
  })

  it('plans the same route from the tiles near the car and home as from the whole dataset', () => {
    const run = (ds: Dataset) => {
      const walk = computeWalkZones(ds, HOME, DEFAULT_ZONES, buildWalkGraph(ds))
      const cal = new Calendar({ schoolHolidays: true })
      return planRoute(
        ds,
        walk,
        cal,
        { ...DEFAULT_ROUTE, start: CAR, startAt: new Date('2027-01-12T19:00:00-05:00'), carCurbM: 6.4 },
        buildDriveGraph(ds),
      )
    }
    const a = run(whole)
    const b = run(merged(tileKeysNear([HOME, CAR], 2500)))
    expect(a.stops.length).toBeGreaterThan(10)
    expect(b.stops.map((s) => s.faceId)).toEqual(a.stops.map((s) => s.faceId))
    expect(b.polyline).toEqual(a.polyline)
  })
})
