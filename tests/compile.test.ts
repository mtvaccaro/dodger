import { describe, expect, it } from 'vitest'
import { compile, distToEdge, normName } from '../scripts/build-data/compile.ts'
import type { Area } from '../scripts/build-data/config.ts'
import type { OsmElement, RawSign } from '../scripts/build-data/fetch.ts'
import { lngLatToStatePlane } from '../scripts/build-data/geo.ts'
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

describe('boroughs and missing rules', () => {
  // Two made-up boroughs, west and east of Border Avenue (north-south along -73.98), and streets on each side.
  const west: Area = {
    id: 'brooklyn',
    signs: 'Brooklyn',
    pluto: 'BK',
    osmTiles: 1,
    rings: [
      [
        [-73.99, 40.66],
        [-73.98, 40.66],
        [-73.98, 40.67],
        [-73.99, 40.67],
      ],
    ],
  }
  const east: Area = {
    ...west,
    id: 'queens',
    signs: 'Queens',
    pluto: 'QN',
    rings: [
      [
        [-73.98, 40.66],
        [-73.97, 40.66],
        [-73.97, 40.67],
        [-73.98, 40.67],
      ],
    ],
  }
  const node = (id: number, lon: number, lat: number): OsmElement => ({ type: 'node', id, lon, lat })
  const way = (id: number, nodes: number[], name: string): OsmElement => ({
    type: 'way',
    id,
    nodes,
    tags: { highway: 'residential', name },
  })
  const osm: OsmElement[] = [
    node(1, -73.98, 40.662),
    node(2, -73.98, 40.664),
    node(3, -73.985, 40.662),
    node(4, -73.985, 40.664),
    node(5, -73.975, 40.662),
    node(6, -73.975, 40.664),
    way(10, [1, 2], 'Border Avenue'),
    way(11, [3, 4], 'West Street'),
    way(12, [5, 6], 'East Street'),
  ]
  const sign = (lng: number, lat: number, street: string, side: string, text: string): RawSign => {
    const [x, y] = lngLatToStatePlane([lng, lat])
    return {
      order_number: 'x',
      record_type: 'Current',
      on_street: street,
      side_of_street: side,
      sign_description: text,
      sign_x_coord: String(x),
      sign_y_coord: String(y),
    }
  }
  const broom = 'NO PARKING (SANITATION BROOM SYMBOL) TUESDAY 11:30AM-1PM <->'
  const signs = [
    sign(-73.985, 40.663, 'WEST STREET', 'W', broom),
    sign(-73.985, 40.663, 'WEST STREET', 'E', 'Description Not Available'),
    sign(-73.975, 40.663, 'EAST STREET', 'W', 'NO STANDING ANYTIME'), // covers a few meters
    sign(-73.975, 40.6631, 'EAST STREET', 'E', broom),
  ]
  // A house on every side, so the sign-less curbs read as no sign data rather than not a parking curb.
  const lots = [-73.9853, -73.9847, -73.9803, -73.9797, -73.9753, -73.9747].map((lng) => ({
    address: '10 SOME STREET',
    unitsres: '2',
    latitude: '40.663',
    longitude: String(lng),
    bldgclass: 'B1',
    numfloors: '3',
    numbldgs: '1',
    lotdepth: '30',
    bldgfront: '20',
    bldgdepth: '40',
  }))
  const { dataset, stats } = compile(
    { signs, hydrants: [], pluto: lots, trees: [], citibike: [], osm },
    null,
    [west, east],
  )
  const face = (name: string, side: 'L' | 'R') => dataset.blockFaces.find((b) => b.name === name && b.side === side)!

  it('gives each side of a street on the line between two boroughs the borough it faces', () => {
    // Border Avenue runs north: its left side is west.
    expect(face('Border Avenue', 'L').borough).toBe('brooklyn')
    expect(face('Border Avenue', 'R').borough).toBe('queens')
    expect(face('West Street', 'R').borough).toBe('brooklyn')
    expect(face('East Street', 'L').borough).toBe('queens')
  })

  it('says why a side has no rule on file, and never on a side with one', () => {
    expect(face('West Street', 'L')).toMatchObject({ disqualified: null })
    expect(face('West Street', 'L').noRules).toBeUndefined()
    expect(face('West Street', 'R')).toMatchObject({ disqualified: 'noData', noRules: 'unreadable' })
    expect(face('East Street', 'L')).toMatchObject({ disqualified: 'noData', noRules: 'noTimedRule' })
    expect(face('Border Avenue', 'L')).toMatchObject({ disqualified: 'noData', noRules: 'noSigns', rules: [] })
    expect(stats.signsNoText).toBe(1)
    expect([...stats.unparsed.keys()]).toEqual([])
  })
})
