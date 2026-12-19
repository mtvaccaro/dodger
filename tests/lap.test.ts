import { describe, expect, it } from 'vitest'
import { buildLap, cleanStreak, earnsVictoryLap } from '../src/engine/lap.ts'
import type { Route, RouteStop } from '../src/engine/router.ts'
import { gridDataset } from './fixture.ts'

const ds = gridDataset()
const faces = new Map(ds.blockFaces.map((f) => [f.id, f]))
const stop = (faceId: string, atM: number, edge: number): RouteStop =>
  ({ faceId, atM, edge, bucket: 1, runwayHours: 24, walkMinutes: 3, nextTicket: null }) as unknown as RouteStop

// East along A St (0 → 1 → 2), then north up 3 Ave (2 → 5): four 100 m blocks.
const route: Route = {
  polyline: [ds.nodes[0], ds.nodes[1], ds.nodes[2], ds.nodes[5]],
  path: [
    { seg: 0, dir: 1, startM: 0, m: 100 },
    { seg: 1, dir: 1, startM: 100, m: 100 },
    { seg: 10, dir: 1, startM: 200, m: 100 },
  ],
  stops: [stop('0R', 50, 0), stop('1R', 150, 1), stop('10R', 250, 2)],
  buckets: [],
  totalM: 300,
  deadheadM: 0,
  leftOut: { '0L': { why: 'tooShort' }, '10L': { why: 'far' }, '1L': { why: 'checked' } },
}

describe('buildLap', () => {
  it('stops the replay where the car parked and keeps only the curbs passed before it', () => {
    const lap = buildLap(route, ds.nodes[2], faces)
    expect(lap.lengthM).toBeCloseTo(200, -1)
    expect(lap.blocks).toBe(2)
    // 0R and 1R were stops (green), 0L was left out (red); 3 Ave comes after the spot; "checked" curbs aren't replayed.
    expect(lap.checks.map((c) => [Math.round(c.atM), c.ok, c.side])).toEqual([
      [50, true, 'right'],
      [50, false, 'left'],
      [150, true, 'right'],
    ])
  })

  it('replays the whole route when the car is parked somewhere off it', () => {
    const lap = buildLap(route, [ds.nodes[8][0] + 0.01, ds.nodes[8][1]], faces)
    expect(lap.blocks).toBe(3)
    expect(lap.checks).toHaveLength(5)
  })

  it('swaps left and right on a block driven against its direction', () => {
    const back: Route = {
      ...route,
      path: [{ seg: 0, dir: -1, startM: 0, m: 100 }],
      polyline: [ds.nodes[1], ds.nodes[0]],
      stops: [stop('0R', 50, 0)],
      leftOut: {},
    }
    expect(buildLap(back, ds.nodes[0], faces).checks[0].side).toBe('left')
  })
})

describe('cleanStreak', () => {
  it('counts moves since the last ticket', () => {
    expect(cleanStreak([])).toBe(0)
    expect(cleanStreak([{ ticket: false }, { ticket: true }, { ticket: false }, { ticket: false }])).toBe(2)
  })
})

describe('earnsVictoryLap', () => {
  it('skips the lap after a long search', () => {
    expect(earnsVictoryLap(6)).toBe(true)
    expect(earnsVictoryLap(undefined)).toBe(true)
    expect(earnsVictoryLap(24)).toBe(true)
    expect(earnsVictoryLap(25)).toBe(false)
    expect(earnsVictoryLap(110)).toBe(false)
  })
})
