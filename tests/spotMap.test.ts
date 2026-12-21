import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { LngLat } from '../src/engine/geo.ts'
import type { Dataset } from '../src/engine/types.ts'
import { LABEL_SIZE, layoutSpotMap, overlaps, shortStreet, textWidth } from '../src/ui/spotMap.ts'

const ds: Dataset = JSON.parse(readFileSync(new URL('../public/data/parkslope.json', import.meta.url), 'utf8'))
// 6th Street between 7th and 6th Avenues, where Matt was parked.
const face = ds.blockFaces.find((b) => b.name === '6th Street' && b.from === '7th Avenue' && b.to === '6th Avenue')!
const sg = ds.segments[face.segment]
const [a, b] = [ds.nodes[sg.nodes[0]], ds.nodes[sg.nodes.at(-1)!]]
const car: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const W = 343
const H = 136

const boxOf = (l: { x: number; y: number; angle: number; text: string }) => ({
  c: [l.x, l.y] as [number, number],
  hw: textWidth(l.text, LABEL_SIZE) / 2,
  hh: LABEL_SIZE / 2,
  angle: l.angle,
})

describe('parked card map', () => {
  it('names the car’s street and its corners, without overlapping labels', () => {
    const m = layoutSpotMap(ds, face, car, null, W, H, 'Home')
    const names = m.labels.map((l) => l.text)
    expect(names).toContain('6th St')
    expect(names.some((n) => n === '6th Ave' || n === '7th Ave')).toBe(true)
    for (let i = 0; i < m.labels.length; i++)
      for (let j = i + 1; j < m.labels.length; j++) expect(overlaps(boxOf(m.labels[i]), boxOf(m.labels[j]))).toBe(false)
    for (const l of m.labels) expect(Math.abs(l.angle)).toBeLessThanOrEqual(90)
  })

  it('fits a home a few blocks away in the frame', () => {
    const m = layoutSpotMap(ds, face, car, [-73.9745, 40.6735], W, H, '8 min walk')
    expect(m.home?.edge).toBeNull()
    const [x, y] = m.home!.at
    expect(x).toBeGreaterThan(0)
    expect(x).toBeLessThan(W)
    expect(y).toBeGreaterThan(0)
    expect(y).toBeLessThan(H)
  })

  it('keeps a home right by the car apart from it', () => {
    const m = layoutSpotMap(ds, face, car, [car[0] + 0.0002, car[1] + 0.0001], W, H, '1 min walk')
    expect(Math.hypot(m.home!.at[0] - m.car[0], m.home!.at[1] - m.car[1])).toBeGreaterThanOrEqual(30)
  })

  it('pins a far home to the edge, pointing its way', () => {
    // Windsor Terrace, south of the car.
    const m = layoutSpotMap(ds, face, car, [-73.98, 40.654], W, H, '25 min walk')
    expect(m.home?.edge).not.toBeNull()
    // South is down the screen.
    expect(m.home!.at[1]).toBeGreaterThan(m.car[1])
    expect(m.homeLabel).not.toBeNull()
  })

  it('shortens names the way street signs do', () => {
    expect(shortStreet('Saint Marks Place')).toBe('St Marks Pl')
    expect(shortStreet('Prospect Park West')).toBe('Prospect Park W')
    expect(shortStreet('7th Avenue')).toBe('7th Ave')
  })
})
