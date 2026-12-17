import { describe, expect, it } from 'vitest'
import { bearing, bearingAt, turnBetween } from '../src/engine/line.ts'
import type { LngLat } from '../src/engine/geo.ts'

describe('turns and bearings', () => {
  it('reads compass bearings', () => {
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(0)
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(90)
    expect(bearing([0, 0], [-1, 0])).toBeCloseTo(270)
  })

  it('names the turn', () => {
    expect(turnBetween(0, 90)).toBe('right')
    expect(turnBetween(0, 270)).toBe('left')
    expect(turnBetween(350, 10)).toBe('straight')
    expect(turnBetween(90, 268)).toBe('uturn')
    expect(turnBetween(300, 30)).toBe('right')
  })

  it('finds the bearing partway along a line', () => {
    const line: LngLat[] = [
      [-73.98, 40.67],
      [-73.98, 40.671],
      [-73.979, 40.671],
    ]
    expect(bearingAt(line, 50)).toBeCloseTo(0)
    expect(bearingAt(line, 150)).toBeCloseTo(90)
  })
})

describe('clearUntil', async () => {
  const { clearUntil } = await import('../src/engine/line.ts')
  // 100 m east, 100 m north, 100 m west, then back south over the start: a square that closes on itself.
  const DX = 100 / (111_320 * Math.cos((40.67 * Math.PI) / 180))
  const DY = 100 / 110_540
  const sq: [number, number][] = [
    [-73.98, 40.67],
    [-73.98 + DX, 40.67],
    [-73.98 + DX, 40.67 + DY],
    [-73.98, 40.67 + DY],
    [-73.98, 40.67 - DY],
  ]
  it('stops just before the line runs into what it already drew', () => {
    const m = clearUntil(sq, 0, 1000)
    // The fourth side reaches the first corner's surroundings 300 m in, less the 20 m reach.
    expect(m).toBeGreaterThan(370)
    expect(m).toBeLessThanOrEqual(390)
  })
  it('goes to the end of a line that never meets itself', () => {
    expect(clearUntil(sq.slice(0, 4), 0, 1000)).toBeCloseTo(300, -1)
  })
  it('stops at the cap', () => {
    expect(clearUntil(sq, 0, 150)).toBeCloseTo(150, 0)
  })
})

describe('overpassLayers', async () => {
  const { overpassLayers } = await import('../src/engine/line.ts')
  const DX = 100 / (111_320 * Math.cos((40.67 * Math.PI) / 180))
  const DY = 100 / 110_540
  it('starts a new layer where the line comes back over itself, and covers it all', () => {
    // Around a 100 m square twice: the second lap lies on the first.
    const sq: [number, number][] = [
      [-73.98, 40.67],
      [-73.98 + DX, 40.67],
      [-73.98 + DX, 40.67 + DY],
      [-73.98, 40.67 + DY],
      [-73.98, 40.67],
      [-73.98 + DX, 40.67],
      [-73.98 + DX, 40.67 + DY],
    ]
    const layers = overpassLayers(sq, 0, 600)
    expect(layers.length).toBeGreaterThan(1)
    expect(layers[0][0]).toBe(0)
    expect(layers.at(-1)![1]).toBe(600)
    for (let i = 1; i < layers.length; i++) expect(layers[i][0]).toBe(layers[i - 1][1])
  })
})
