import { describe, expect, it } from 'vitest'
import type { LngLat } from '../src/engine/geo.ts'
import {
  addFix,
  isDrivingSpeed,
  isOffRoute,
  locateOnRoute,
  rerouteWaitMs,
  type TrackFix,
} from '../src/engine/reroute.ts'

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
  const at = (northM: number, eastM = 0): LngLat => [-73.98 + eastM / 84_300, 40.67 + northM / 111_000]
  /** One fix a second at `mps` due north, with the phone's speed (or none) and accuracy. */
  const drive = (mps: number, seconds: number, speed?: number | null, acc = 5) => {
    let track: TrackFix[] = []
    for (let s = 0; s <= seconds; s++) track = addFix(track, { at: at(mps * s), t: s * 1000, speed, acc })
    return track
  }
  // A fixed sequence of 10–20 m jumps in all directions around one spot, so the test is the same every run.
  const jitter = (seconds: number, speed?: number | null) => {
    let track: TrackFix[] = []
    for (let s = 0; s <= seconds; s++) {
      const r = 10 + ((s * 7) % 11)
      const a = s * 2.4
      track = addFix(track, { at: at(r * Math.cos(a), r * Math.sin(a)), t: s * 1000, speed, acc: 5 })
    }
    return track
  }
  const everySecond = (track: TrackFix[]) => track.map((_, i) => isDrivingSpeed(track.slice(0, i + 1)))

  it('reads a steady 10 m/s as driving once it has lasted', () => {
    expect(isDrivingSpeed(drive(10, 8))).toBe(true)
    // Not in the first couple of seconds.
    expect(isDrivingSpeed(drive(10, 2))).toBe(false)
  })

  it('reads slow driving, looking for a spot, as driving given a little longer', () => {
    expect(isDrivingSpeed(drive(5, 10))).toBe(true)
  })

  it('never reads walking or a jog as driving', () => {
    expect(everySecond(drive(1.4, 20)).some(Boolean)).toBe(false)
    expect(everySecond(drive(2.5, 20)).some(Boolean)).toBe(false)
  })

  it('never reads GPS jitter standing still as driving', () => {
    expect(everySecond(jitter(20)).some(Boolean)).toBe(false)
  })

  it('never reads one big jump as driving', () => {
    let track: TrackFix[] = []
    for (let s = 0; s <= 10; s++) track = addFix(track, { at: at(s === 6 ? 15 : 0), t: s * 1000, acc: 5 })
    expect(everySecond(track).some(Boolean)).toBe(false)
  })

  it('trusts the phone’s own speed: 0 is standing still whatever the position does', () => {
    expect(everySecond(jitter(20, 0)).some(Boolean)).toBe(false)
    expect(isDrivingSpeed(drive(10, 8, 0))).toBe(false)
    expect(isDrivingSpeed(drive(10, 8, 9))).toBe(true)
  })

  it('needs the phone’s speed to agree with the ground covered', () => {
    // A noisy speed reading while the position jumps around one spot.
    expect(everySecond(jitter(20, 12)).some(Boolean)).toBe(false)
  })

  it('takes off each fix’s accuracy: a vague fix can’t make a car move', () => {
    expect(isDrivingSpeed(drive(6, 7, null, 30))).toBe(false)
  })

  it('forgets old fixes', () => {
    let track = drive(10, 5)
    track = addFix(track, { at: at(50), t: 60_000 })
    expect(track).toHaveLength(1)
  })
})

describe('driving speed, from the phone’s own speed', () => {
  it('counts from when the car pulled away, not from the oldest fix', () => {
    let track: TrackFix[] = []
    // Ten seconds at a light, then 8 m/s.
    for (let s = 0; s <= 10; s++) track = addFix(track, { at: [-73.98, 40.67], t: s * 1000, speed: 0, acc: 5 })
    for (let s = 1; s <= 8; s++)
      track = addFix(track, { at: [-73.98, 40.67 + (8 * s) / 111_000], t: (10 + s) * 1000, speed: 8, acc: 5 })
    expect(isDrivingSpeed(track)).toBe(true)
  })
})

describe('rerouting again after a failure', () => {
  it('waits 4 s, then backs off to 8, 16 and at most 30 s', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(rerouteWaitMs)).toEqual([4000, 4000, 8000, 16000, 30000, 30000, 30000])
  })
})

describe('driving speed, without the phone’s speed', () => {
  const p0: LngLat = [-73.98, 40.67]
  const east = (m: number): LngLat => [p0[0] + m / 84_300, p0[1]]

  it('never reads one jump that then stays put as driving, however far or vague', () => {
    for (const acc of [5, 10, 20, 30, 50])
      for (const shift of [80, 100, 150, 200, 300]) {
        let track: TrackFix[] = []
        let driving = 0
        for (let t = 0; t <= 60; t++) {
          track = addFix(track, { at: t < 25 ? p0 : east(shift), t: t * 1000, speed: null, acc })
          if (isDrivingSpeed(track)) driving++
        }
        expect(driving, `accuracy ${acc} m, jump ${shift} m`).toBe(0)
      }
  })

  it('counts pulling away from a light without waiting for the stop to age out', () => {
    let track: TrackFix[] = []
    for (let t = 0; t <= 12; t++) track = addFix(track, { at: p0, t: t * 1000, acc: 5 })
    for (let s = 1; s <= 8; s++) track = addFix(track, { at: east(8 * s), t: (12 + s) * 1000, acc: 5 })
    expect(isDrivingSpeed(track)).toBe(true)
  })
})
