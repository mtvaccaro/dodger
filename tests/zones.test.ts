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

describe('painted blocks', () => {
  it('override walk time: always is green, never is out, both curbs', () => {
    const ds = gridDataset({})
    const home = ds.nodes[0]
    const plain = computeWalkZones(ds, home, { green: 1, yellow: 2, red: 3 })
    const painted = computeWalkZones(ds, home, { green: 1, yellow: 2, red: 3 }, undefined, { 11: 'always', 0: 'never' })
    // Segment 11 (3 Ave, far corner) is out on a short walk, green once painted, and scores as a green walk.
    expect(plain.get('11L')!.zone).toBe('out')
    expect(painted.get('11L')!.zone).toBe('green')
    expect(painted.get('11R')!.zone).toBe('green')
    expect(painted.get('11L')!.effort).toBeLessThanOrEqual(1)
    expect(painted.get('11L')!.minutes).toBe(plain.get('11L')!.minutes)
    // Segment 0 starts at home: green on foot, out when painted never.
    expect(plain.get('0L')!.zone).toBe('green')
    expect(painted.get('0L')!.zone).toBe('out')
  })
})

describe('suggested painting', () => {
  it('marks 4th Ave and Flatbush never and Prospect Park West always, on the real dataset', async () => {
    const { readFileSync } = await import('node:fs')
    const { suggestedPaint } = await import('../src/engine/zones.ts')
    const ds = JSON.parse(readFileSync('public/data/parkslope.json', 'utf8'))
    const p = suggestedPaint(ds)
    const by = (name: string) =>
      ds.segments.flatMap((s: { name: string }, i: number) => (s.name === name ? [p[i]] : []))
    expect(new Set(by('4th Avenue'))).toEqual(new Set(['never']))
    expect(new Set(by('Flatbush Avenue'))).toEqual(new Set(['never']))
    expect(new Set(by('Prospect Park West'))).toEqual(new Set(['always']))
    expect(by('5th Avenue').every((x: unknown) => x === undefined)).toBe(true)
  })
})
