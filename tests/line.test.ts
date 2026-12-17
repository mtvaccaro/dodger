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
