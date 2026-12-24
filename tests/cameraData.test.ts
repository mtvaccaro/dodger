import { describe, expect, it } from 'vitest'
import {
  aceLanes,
  cameraSites,
  cameraTiles,
  cornerIndex,
  findCamera,
  matchLanes,
  nameScore,
  parseLaneHours,
  parseLocation,
  routeBase,
  tidy,
  type RawLane,
} from '../scripts/build-data/cameras.ts'
import type { LngLat } from '../src/engine/geo.ts'
import { gridDataset } from './fixture.ts'

const WEEKDAYS = 0b0111110

describe('reading a camera ticket location', () => {
  it('undoes run-together and abbreviated spellings', () => {
    expect(tidy('UNION TPKE')).toBe('UNION TURNPIKE')
    expect(tidy('KINGS HWY')).toBe('KINGS HIGHWAY')
    expect(tidy('N.CONDUIT AVE')).toBe('N CONDUIT AVE')
    expect(tidy('BAY47TH ST')).toBe('BAY 47TH ST')
    expect(tidy('FT HAMILTON PKWY')).toBe('FORT HAMILTON PKWY')
    expect(tidy('ST NICHOLAS PL')).toBe('SAINT NICHOLAS PL')
    expect(tidy('E84TH ST')).toBe('E 84TH ST')
  })

  it('reads direction, street and cross street, trying a split street type only second', () => {
    expect(parseLocation('SB FLATBUSH AVE @ LAFAYETTE AVE')).toEqual([
      { dir: 'SB', main: 'FLATBUSH AVE', cross: 'LAFAYETTE AVE' },
    ])
    expect(parseLocation('BEACH CHANNEL DR (W/B) @ B 140TH ST')[0]).toEqual({
      dir: 'WB',
      main: 'BEACH CHANNEL DR',
      cross: 'B 140TH ST',
    })
    // "FOREST" isn't "FORE ST", but "UTICAAVE" is "UTICA AVE".
    expect(parseLocation('SB WILLOW RD W @ FOREST AVE')[0].cross).toBe('FOREST AVE')
    expect(parseLocation('WB KINGS HWY @ UTICAAVE').map((l) => l.cross)).toEqual(['UTICAAVE', 'UTICA AVE'])
    expect(parseLocation('FLATBUSH AVE')).toEqual([])
  })

  it('keeps lettered avenues apart from West, East and the rest', () => {
    expect(nameScore('AVE J', 'Avenue J')).toBeGreaterThan(0)
    expect(nameScore('AVE W', 'West Avenue')).toBe(0)
    expect(nameScore('AVE W', 'Avenue J')).toBe(0)
    expect(nameScore('FLATBUSH AVE', 'Flatbush Avenue')).toBeGreaterThan(0)
  })
})

describe('matching a camera to the block it watches', () => {
  // The fixture grid: avenues run north (1 Ave, 2 Ave, 3 Ave), streets east (A St, B St, C St). 2 Ave is segment 8
  // from node 1 north to node 4 (B St), then segment 9 north to node 7; B St is segments 2 and 3.
  const match = (text: string, ds = gridDataset()) => findCamera(ds, cornerIndex(ds), 'brooklyn', parseLocation(text))

  it('picks the block a car is on driving the ticket direction toward the corner', () => {
    expect(match('NB 2ND AVE @ B ST')).toMatchObject({ seg: 8, dir: 1 })
    expect(match('SB 2 AVE @ B ST')).toMatchObject({ seg: 9, dir: -1 })
    expect(match('EB B ST @ 2 AVE')).toMatchObject({ seg: 2, dir: 1 })
  })

  it('takes the block leaving the corner when the one into it runs one-way the other way', () => {
    const ds = gridDataset({ oneway: { '1-4': -1 } })
    expect(match('NB 2 AVE @ B ST', ds)).toMatchObject({ seg: 9, dir: 1 })
  })

  it('finds a ticket written in the next borough', () => {
    const ds = gridDataset()
    expect(findCamera(ds, cornerIndex(ds), 'queens', parseLocation('NB 2 AVE @ B ST'))).toMatchObject({ seg: 8 })
  })

  it('gives up without a direction or a corner', () => {
    expect(match('2 AVE @ B ST')).toBeNull()
    expect(match('NB 2 AVE @ Z ST')).toBeNull()
    expect(match('NB 1 AVE @ 2 AVE')).toBeNull()
  })
})

describe('bus lanes', () => {
  it("reads DOT's hours", () => {
    expect(parseLaneHours('24 Hours', '7 Days/Week')).toBeUndefined()
    expect(parseLaneHours('7AM-10AM/4PM-7PM', 'Mon - Fri')).toEqual([
      [WEEKDAYS, 420, 600],
      [WEEKDAYS, 960, 1140],
    ])
    expect(parseLaneHours('7 AM - 10 AM, 2PM - 7 PM', 'Mon-Fri')).toEqual([
      [WEEKDAYS, 420, 600],
      [WEEKDAYS, 840, 1140],
    ])
    expect(parseLaneHours('7AM-7PM', 'Mon - Sat')).toEqual([[0b1111110, 420, 1140]])
    expect(parseLaneHours('24 Hours', 'Mon - Fri')).toEqual([[WEEKDAYS, 0, 0]])
    expect(parseLaneHours('sometimes', 'Mon - Fri')).toBeNull()
  })

  it('names routes without their SBS mark or branch', () => {
    expect(routeBase('B44+')).toBe('B44')
    expect(routeBase('M14 A')).toBe('M14')
    expect(routeBase('SIM1/SIM1C')).toBe('SIM1')
  })

  // B St (segments 2 and 3) runs east along y = 1; a lane drawn 5 m north of it, the length of both blocks.
  const ds = gridDataset()
  const [w, e] = [ds.nodes[3], ds.nodes[5]]
  const north = 5 / 110_540
  const lane = (over: Partial<RawLane> = {}): RawLane => ({
    coords: [[[w[0], w[1] + north] as LngLat, [e[0], e[1] + north] as LngLat]],
    street: 'B ST',
    boro: 'BK',
    hours: '7AM-10AM',
    days: 'Mon - Fri',
    direction: 'EB',
    routes: [],
    ...over,
  })

  it('puts a lane on the blocks it runs along, not the ones crossing it', () => {
    const got = matchLanes(ds, [lane()])
    expect([...got.keys()].sort()).toEqual([2, 3])
  })

  it('counts a lane as camera enforced on an ACE route, or with ACE tickets at a stop beside it', () => {
    const stop = { at: [ds.nodes[4][0], ds.nodes[4][1] + 20 / 110_540] as LngLat, n: 5 }
    expect(aceLanes([lane({ routes: ['B44+'] })], new Set(['B44']), [])).toEqual([true])
    expect(aceLanes([lane()], new Set(['B44']), [])).toEqual([false])
    expect(aceLanes([lane()], new Set(), [stop])).toEqual([true])
    expect(aceLanes([lane()], new Set(), [{ ...stop, n: 1 }])).toEqual([false])
    // The same lane farther along, out of the stop's reach, counts too.
    const far = lane({
      coords: [
        [
          [e[0], e[1] + north],
          [e[0] + 0.01, e[1] + north],
        ],
      ],
    })
    expect(aceLanes([lane(), far], new Set(), [stop])).toEqual([true, true])
  })

  it('writes camera sites: speed and red light from tickets, bus lanes with their hours, in their tiles', () => {
    const { sites, report } = cameraSites(
      ds,
      {
        tickets: [
          { kind: 'speed', borough: 'brooklyn', text: 'NB 2ND AVE @ B ST', tickets: 500 },
          { kind: 'redLight', borough: 'brooklyn', text: 'SB 2 AVE @ C ST', tickets: 50 },
          { kind: 'speed', borough: 'brooklyn', text: 'NB 2 AVE @ Z ST', tickets: 50 },
          { kind: 'speed', borough: 'brooklyn', text: 'NB 3 AVE @ B ST', tickets: 3 },
          { kind: 'busLane', borough: 'brooklyn', text: 'EB B ST @ 2 AVE', tickets: 80 },
        ],
        lanes: [lane()],
        aceRoutes: [],
        aceStops: [],
      },
      { locations: { 'brooklyn|SB 2 AVE @ C ST': 'SB 2 AVE @ B ST' } },
    )
    expect(sites).toContainEqual({ seg: 8, dir: 1, kind: 'speed' })
    expect(sites).toContainEqual({ seg: 9, dir: -1, kind: 'redLight' })
    // The fixed camera is on segment 2 (driving east into 2 Ave). The lane runs on 3 too, but with no ACE route or
    // tickets there, only the fixed camera's block counts.
    expect(sites).toContainEqual({ seg: 2, dir: 1, kind: 'busLane', hours: [[WEEKDAYS, 420, 600]], fixed: true })
    expect(sites.filter((s) => s.kind === 'busLane')).toHaveLength(1)
    expect(report.speed).toMatchObject({ locations: 2, matched: 1 })
    expect(report.unmatched.map((r) => r.text)).toEqual(['NB 2 AVE @ Z ST'])
    const tiles = cameraTiles(ds, sites)
    expect([...tiles.values()].flatMap((t) => t.sites)).toHaveLength(sites.length)
  })
})
