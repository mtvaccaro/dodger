import { describe, expect, it } from 'vitest'
import { DEFAULT_ZONES, walkChoice, zonesForWalk } from '../src/engine/zones.ts'
import { entryFor } from '../src/ui/firstRun.ts'

describe('first run', () => {
  it('opens the app for someone who set home and walk distance before the car-first onboarding', () => {
    // A dodger.prefs blob as the old onboarding saved it: home and hand-sized rings, no `welcomed`.
    const old = { onboarded: true, home: [-73.977, 40.674], zones: { green: 6, yellow: 11, red: 17 } }
    expect(entryFor(old)).toBe('app')
    // Their rings aren't one of the walk answers, so the walk question shows none picked and keeps them.
    expect(walkChoice(old.zones)).toBeNull()
  })

  it('starts a fresh device at Welcome', () => {
    expect(entryFor({ onboarded: false, home: null })).toBe('onboarding')
  })

  it('opens home setup, not Welcome again, when Settings asks to change home', () => {
    // Settings → Home clears `onboarded`. With a home, or after the car-first run without one, that means home setup.
    expect(entryFor({ onboarded: false, home: [-73.977, 40.674] })).toBe('homeSetup')
    expect(entryFor({ onboarded: false, home: null, welcomed: true })).toBe('homeSetup')
    // Finished the car-first run without a home: still the app.
    expect(entryFor({ onboarded: true, home: null, welcomed: true })).toBe('app')
  })

  it('derives yellow and red from the walk answer', () => {
    expect(zonesForWalk(5)).toEqual(DEFAULT_ZONES)
    expect(zonesForWalk(10)).toEqual({ green: 10, yellow: 14, red: 19 })
    expect(zonesForWalk(15)).toEqual({ green: 15, yellow: 19, red: 24 })
    expect(walkChoice(DEFAULT_ZONES)).toBe(5)
    expect(walkChoice({ green: 10, yellow: 14, red: 19 })).toBe(10)
  })
})
