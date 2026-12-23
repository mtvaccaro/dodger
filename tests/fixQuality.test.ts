import { describe, expect, it } from 'vitest'
import { PARK_FIX, preciseEnough } from '../src/ui/fixQuality.ts'

// DODGER-218: Save where I parked only places the car from a reading that's fresh and good to about half a block.
describe('park fix quality', () => {
  it('takes readings good to 50 m', () => {
    expect(preciseEnough(5)).toBe(true)
    expect(preciseEnough(PARK_FIX.maxAccuracyM)).toBe(true)
  })
  it('drops rough readings (wifi or cell towers indoors)', () => {
    expect(preciseEnough(65)).toBe(false)
    expect(preciseEnough(1400)).toBe(false)
  })
  it('drops readings with no usable accuracy', () => {
    expect(preciseEnough(undefined)).toBe(false)
    expect(preciseEnough(null)).toBe(false)
    expect(preciseEnough(Number.NaN)).toBe(false)
    expect(preciseEnough(Number.POSITIVE_INFINITY)).toBe(false)
    expect(preciseEnough(-1)).toBe(false)
  })
  it('asks the browser for a reading made in the last few seconds, not the 30 s cache', () => {
    expect(PARK_FIX.maxAgeMs).toBeLessThanOrEqual(5_000)
  })
})
