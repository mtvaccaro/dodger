import { readFileSync } from 'node:fs'
import { withHoles } from '../src/engine/tiles.ts'
import { describe, expect, it } from 'vitest'
import type { LngLat } from '../src/engine/geo.ts'
import type { Dataset } from '../src/engine/types.ts'
import { HOME_LABEL_SIZE, LABEL_SIZE, layoutSpotMap, overlaps, shortStreet, textWidth } from '../src/ui/spotMap.ts'

const ds: Dataset = withHoles(JSON.parse(readFileSync(new URL('../public/data/parkslope.json', import.meta.url), 'utf8')))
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
    expect(Math.hypot(m.home!.at[0] - m.car[0], m.home!.at[1] - m.car[1])).toBeGreaterThanOrEqual(28)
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

  describe('over many blocks', () => {
    const faces = ds.blockFaces.filter((f) => !f.disqualified && f.rules.length)
    const step = Math.max(1, Math.floor(faces.length / 150))
    const sample = faces.filter((_, i) => i % step === 0).slice(0, 150)
    const M_LNG = 84_300
    const M_LAT = 110_540
    // Home on the car's own block (8 m, 25 m), a few blocks off, far away, and not set; at both card heights.
    const homes: [string, (c: LngLat) => LngLat | null][] = [
      ['none', () => null],
      ['8 m', (c) => [c[0] + (8 * 0.6) / M_LNG, c[1] + (8 * 0.8) / M_LAT]],
      ['25 m', (c) => [c[0] - (25 * 0.6) / M_LNG, c[1] + (25 * 0.8) / M_LAT]],
      ['far', (c) => [c[0] + 0.02, c[1] - 0.015]],
    ]
    const cases = sample.flatMap((f) => {
      const s = ds.segments[f.segment]
      const [p, q] = [ds.nodes[s.nodes[0]], ds.nodes[s.nodes.at(-1)!]]
      const at: LngLat = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      return homes.flatMap(([kind, home]) =>
        [136, 120].map((h) => ({ f, at, kind, h, m: layoutSpotMap(ds, f, at, home(at), W, h, '1 min walk') })),
      )
    })

    it('always names the car’s street', () => {
      const missing = cases.filter((c) => !c.m.labels.some((l) => l.text === shortStreet(c.f.name)))
      expect(missing.map((c) => `${c.f.id} ${c.kind}`)).toEqual([])
    })

    it('keeps home and its label clear of the car, inside the frame', () => {
      const bad = cases.filter(({ m, h }) => {
        if (!m.home || !m.homeLabel) return false
        if (Math.hypot(m.home.at[0] - m.car[0], m.home.at[1] - m.car[1]) < 28) return true
        const tw = textWidth('1 min walk', HOME_LABEL_SIZE)
        const { at: p, anchor } = m.homeLabel
        const cx = anchor === 'start' ? p[0] + tw / 2 : anchor === 'end' ? p[0] - tw / 2 : p[0]
        const box = { c: [cx, p[1]] as [number, number], hw: tw / 2, hh: HOME_LABEL_SIZE / 2, angle: 0 }
        return (
          overlaps(box, { c: m.car, hw: 15, hh: 15, angle: 0 }) ||
          cx - tw / 2 < 0 ||
          cx + tw / 2 > W ||
          p[1] - HOME_LABEL_SIZE / 2 < 0 ||
          p[1] + HOME_LABEL_SIZE / 2 > h
        )
      })
      expect(bad.map((c) => `${c.f.id} ${c.kind}`)).toEqual([])
    })

    it('never overlaps street names', () => {
      const bad = cases.filter(({ m }) =>
        m.labels.some((l, i) => m.labels.some((k, j) => j > i && overlaps(boxOf(l), boxOf(k)))),
      )
      expect(bad.map((c) => `${c.f.id} ${c.kind}`)).toEqual([])
    })

    it('shows most of the car’s side past the car marker when the map is on the car', () => {
      const bad = cases.filter(({ m, kind }) => {
        if (kind !== 'none' && kind !== 'far') return false
        const pts = m.curb
          .slice(1)
          .split('L')
          .map((p) => p.split(' ').map(Number))
        let len = 0
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
        return len - 28 < len / 2
      })
      expect(bad.map((c) => `${c.f.id} ${c.kind}`)).toEqual([])
    })
  })
})
