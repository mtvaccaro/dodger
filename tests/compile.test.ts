import { describe, expect, it } from 'vitest'
import { distToEdge, normName } from '../scripts/build-data/compile.ts'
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
