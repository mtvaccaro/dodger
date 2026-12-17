import { describe, expect, it } from 'vitest'
import { computeWalkZones, WALK_M_PER_MIN, zoneFor } from '../src/engine/zones.ts'
import { gridDataset } from './fixture.ts'

describe('walk zones', () => {
  const ds = gridDataset()

  it('measures walking along streets, not straight lines', () => {
    const z = computeWalkZones(ds, ds.nodes[0], { green: 5, yellow: 9, red: 14 })
    // Segment 0 (A St, node 0 -> 1): middle is 50 m away.
    expect(z.get('0L')!.minutes).toBeCloseTo(50 / WALK_M_PER_MIN, 1)
    // Segment 11 (3 Ave, node 5 -> 8): nearest end is node 5, 300 m away, plus 50 m.
    expect(z.get('11R')!.minutes).toBeCloseTo(350 / WALK_M_PER_MIN, 1)
  })

  it('assigns zones by limits', () => {
    const limits = { green: 5, yellow: 9, red: 14 }
    expect(zoneFor(4.9, limits)).toBe('green')
    expect(zoneFor(5, limits)).toBe('green')
    expect(zoneFor(8, limits)).toBe('yellow')
    expect(zoneFor(13, limits)).toBe('red')
    expect(zoneFor(15, limits)).toBe('out')
  })
})
