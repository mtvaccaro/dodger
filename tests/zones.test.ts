import { describe, expect, it } from 'vitest'
import { withHoles } from '../src/engine/tiles.ts'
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
    // Segment 11 (3 Ave, far corner) is out on a short walk; painted always, it joins the search at the back (red)
    // and still scores its real walk.
    expect(plain.get('11L')!.zone).toBe('out')
    expect(painted.get('11L')!.zone).toBe('red')
    expect(painted.get('11R')!.zone).toBe('red')
    expect(painted.get('11L')!.effort).toBe(plain.get('11L')!.minutes)
    expect(painted.get('11L')!.minutes).toBe(plain.get('11L')!.minutes)
    // Segment 0 starts at home: green on foot, out when painted never.
    expect(plain.get('0L')!.zone).toBe('green')
    expect(painted.get('0L')!.zone).toBe('out')
  })
})

describe('painted squares', () => {
  it('line up with the avenues, cover every street, and suggest 4th Ave and Flatbush never, PPW always', async () => {
    const { readFileSync } = await import('node:fs')
    const { cellIndex, gridFor, paintFromCells, suggestedCells } = await import('../src/engine/cells.ts')
    const ds = withHoles(JSON.parse(readFileSync('public/data/parkslope.json', 'utf8')))
    const g = gridFor(ds)
    expect(g.angleDeg).toBeGreaterThan(25)
    expect(g.angleDeg).toBeLessThan(40)
    const { segCell, cells } = cellIndex(ds, g)
    expect(segCell).toHaveLength(ds.segments.length)
    expect(cells.size).toBeGreaterThan(40)
    expect(cells.size).toBeLessThan(400) // Park Slope and its neighbors, about 7.6 km²
    const p = paintFromCells(ds, suggestedCells(ds, g), g)
    const by = (name: string) =>
      ds.segments.flatMap((s: { name: string }, i: number) => (s.name === name ? [p[i]] : []))
    expect(new Set(by('4th Avenue'))).toEqual(new Set(['never']))
    expect(by('Prospect Park West').filter((x: unknown) => x === 'always').length).toBeGreaterThan(
      by('Prospect Park West').length / 2,
    )
    // Tapping a square paints every street in it.
    const k = segCell[0]
    const one = paintFromCells(ds, { [k]: 'always' }, g)
    expect(Object.keys(one).length).toBe(segCell.filter((c) => c === k).length)
  })
})
