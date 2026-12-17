import { describe, expect, it } from 'vitest'
import { haversineMeters } from '../src/engine/geo.ts'

describe('haversineMeters', () => {
  it('measures one Park Slope avenue block (~5th Ave to 6th Ave on Union St) at roughly 250 m', () => {
    const d = haversineMeters([-73.9811, 40.6765], [-73.9787, 40.675])
    expect(d).toBeGreaterThan(200)
    expect(d).toBeLessThan(300)
  })
})
