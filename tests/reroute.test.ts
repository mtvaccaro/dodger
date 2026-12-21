import { describe, expect, it } from 'vitest'
import type { LngLat } from '../src/engine/geo.ts'
import { addFix, isDrivingSpeed, isOffRoute, locateOnRoute } from '../src/engine/reroute.ts'
import type { Fix } from '../src/engine/parkGuess.ts'

// About 111 m per 0.001° of latitude; 84 m per 0.001° of longitude here.
const N = 0.001
// North 333 m, then east 252 m, then north again: legs of about 333, 252 and 333 m.
const line: LngLat[] = [
  [-73.98, 40.67],
  [-73.98, 40.67 + 3 * N],
  [-73.977, 40.67 + 3 * N],
  [-73.977, 40.67 + 6 * N],
]

describe('where you are on the route', () => {
  it('finds you on the current leg', () => {
    const hit = locateOnRoute(line, [-73.98, 40.671], 0, 333)
    expect(hit!.offM).toBeLessThan(1)
    expect(hit!.alongM).toBeCloseTo(111, -1)
  })

  it('counts driving ahead to a later leg as progress, not as off the route', () => {
    const hit = locateOnRoute(line, [-73.977, 40.675], 0, 333)
    expect(hit!.offM).toBeLessThan(1)
    expect(hit!.alongM).toBeGreaterThan(585)
  })

  it('is far from the route a block over', () => {
    const hit = locateOnRoute(line, [-73.982, 40.671], 0, 333)
    expect(hit!.offM).toBeGreaterThan(150)
  })
})

describe('off the route', () => {
  const on = { offM: 10, alongM: 0 }
  const near = { offM: 50, alongM: 0 }
  const far = { offM: 300, alongM: 0 }

  it('after joining, any wrong turn counts', () => {
    expect(isOffRoute(on, { joined: true, driving: false })).toBe(false)
    expect(isOffRoute(near, { joined: true, driving: false })).toBe(true)
    expect(isOffRoute(null, { joined: true, driving: true })).toBe(true)
  })

  it('before joining, walking to the car is not off the route', () => {
    expect(isOffRoute(far, { joined: false, driving: false })).toBe(false)
  })

  it('before joining, driving somewhere else entirely is', () => {
    // Planned from the parked car, but you're already driving elsewhere: the route is never joined.
    expect(isOffRoute(far, { joined: false, driving: true })).toBe(true)
    // Pulling out of a spot a little way from the first leg isn't.
    expect(isOffRoute(near, { joined: false, driving: true })).toBe(false)
  })
})

describe('driving speed', () => {
  const at = (northM: number): LngLat => [-73.98, 40.67 + northM / 111_000]
  const drive = (mps: number, seconds: number, speed?: number | null) => {
    let track: Fix[] = []
    for (let s = 0; s <= seconds; s++) track = addFix(track, { at: at(mps * s), t: s * 1000, speed })
    return track
  }

  it('reads 10 m/s over a few seconds as driving', () => {
    expect(isDrivingSpeed(drive(10, 5))).toBe(true)
  })

  it('reads walking as not driving', () => {
    expect(isDrivingSpeed(drive(1.4, 10))).toBe(false)
  })

  it('needs a few seconds of fixes, so one GPS jump is not driving', () => {
    let track: Fix[] = []
    track = addFix(track, { at: at(0), t: 0 })
    track = addFix(track, { at: at(12), t: 1000 })
    expect(isDrivingSpeed(track)).toBe(false)
  })

  it('takes the phone’s own speed when it has one', () => {
    expect(isDrivingSpeed([{ at: at(0), t: 0, speed: 9 }])).toBe(true)
    expect(isDrivingSpeed(drive(0, 5, 0))).toBe(false)
  })

  it('forgets old fixes', () => {
    let track = drive(10, 5)
    track = addFix(track, { at: at(50), t: 60_000 })
    expect(track).toHaveLength(1)
  })
})
