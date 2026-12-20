import { describe, expect, it } from 'vitest'
import { compile, distToEdge, normName } from '../scripts/build-data/compile.ts'
import type { OsmElement } from '../scripts/build-data/fetch.ts'
import type { LngLat } from '../src/engine/geo.ts'

describe('normName', () => {
  it('matches DOT and OSM spellings of the same street', () => {
    expect(normName('5 AVENUE')).toBe(normName('5th Avenue'))
    expect(normName('ST JOHNS PLACE')).toBe(normName('Saint Johns Place'))
    expect(normName("Saint John's Place")).toBe(normName('ST JOHNS PLACE'))
    expect(normName('PROSPECT PARK WEST')).toBe(normName('Prospect Park West'))
    expect(normName('1 STREET')).toBe(normName('1st Street'))
    expect(normName('1 STREET')).not.toBe(normName('1st Place'))
  })
})

describe('distToEdge', () => {
  // An L-shaped (non-convex) boundary about 1 km on a side.
  const L: LngLat[] = [
    [-73.99, 40.66],
    [-73.978, 40.66],
    [-73.978, 40.665],
    [-73.984, 40.665],
    [-73.984, 40.669],
    [-73.99, 40.669],
  ]
  it('measures to the nearest edge, including the inner corner', () => {
    expect(distToEdge([-73.99, 40.664], L)).toBeLessThan(1)
    // 0.0002 degrees of latitude above the inner edge is about 22 m.
    expect(distToEdge([-73.981, 40.6652], L)).toBeGreaterThan(20)
    expect(distToEdge([-73.981, 40.6652], L)).toBeLessThan(25)
    expect(distToEdge([-73.987, 40.6645], L)).toBeGreaterThan(250)
  })
})

describe('curbs with no signs', () => {
  // Inside Park Slope, about 110 m north-south. A divided street (two one-ways about 21 m apart, opposite ways), a
  // street with a house on its west side, and a street with nothing built along it. No signs anywhere.
  const node = (id: number, lon: number, lat: number): OsmElement => ({ type: 'node', id, lon, lat })
  const way = (id: number, nodes: number[], tags: Record<string, string>): OsmElement => ({ type: 'way', id, nodes, tags })
  const osm: OsmElement[] = [
    node(1, -73.98, 40.67),
    node(2, -73.98, 40.671),
    node(3, -73.97975, 40.671),
    node(4, -73.97975, 40.67),
    node(5, -73.976, 40.67),
    node(6, -73.976, 40.671),
    node(7, -73.974, 40.67),
    node(8, -73.974, 40.671),
    way(10, [1, 2], { highway: 'residential', name: 'Twin Street', oneway: 'yes' }),
    way(11, [3, 4], { highway: 'residential', name: 'Twin Street', oneway: 'yes' }),
    way(12, [5, 6], { highway: 'residential', name: 'Lot Street' }),
    way(13, [7, 8], { highway: 'residential', name: 'Bare Street' }),
  ]
  const lot = {
    address: '10 LOT STREET',
    unitsres: '4',
    latitude: '40.6705',
    longitude: '-73.9762',
    bldgclass: 'B1',
    numfloors: '3',
    numbldgs: '1',
    lotdepth: '30',
    bldgfront: '20',
    bldgdepth: '40',
  }
  const { dataset, stats } = compile({ signs: [], hydrants: [], pluto: [lot], trees: [], citibike: [], osm })
  const faces = (name: string) => dataset.blockFaces.filter((b) => b.name === name)
  const why = (id: string) => stats.noSign.find((f) => f.id === id)?.exclude

  it('marks the median side of a divided street as not a parking curb', () => {
    const twin = faces('Twin Street')
    expect(twin).toHaveLength(4)
    // Each carriageway runs the other way, so its twin is on its right (the side toward the other one).
    for (const b of twin.filter((f) => f.side === 'R')) expect(why(b.id)).toBe('median')
    for (const b of twin) expect(b.disqualified).toBe('notParking')
  })

  it('keeps a residential curb with a house on it as no sign data, and one with nothing built along it out', () => {
    const lotSt = faces('Lot Street')
    const west = lotSt.find((b) => b.side === 'L')! // runs north, so its left is west
    const east = lotSt.find((b) => b.side === 'R')!
    expect(west.disqualified).toBe('noData')
    expect(why(west.id)).toBeNull()
    expect(east.disqualified).toBe('notParking')
    expect(why(east.id)).toBe('noFrontage')
    for (const b of faces('Bare Street')) expect(b.disqualified).toBe('notParking')
  })
})
