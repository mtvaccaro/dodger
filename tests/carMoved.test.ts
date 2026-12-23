import { describe, expect, it } from 'vitest'
import {
  carMovedAsk,
  drivingAway,
  DRIVING_QUIET_MS,
  FAR_M,
  type MovedCar,
  type MovedInput,
} from '../src/engine/carMoved.ts'
import type { LngLat } from '../src/engine/geo.ts'
import { OPEN_DRIVE_MAX_MS, type Fix, type OpenDrive } from '../src/engine/parkGuess.ts'

const LAT0 = 40.67
const M_LNG = 1 / (111_320 * Math.cos((LAT0 * Math.PI) / 180))
const M_LAT = 1 / 110_540
const ORIGIN: LngLat = [-73.98, LAT0]
/** A point `x` m east and `y` m north of the car. */
const p = (x: number, y = 0): LngLat => [ORIGIN[0] + x * M_LNG, ORIGIN[1] + y * M_LAT]

const H = 3600_000
const NOW = Date.UTC(2026, 11, 22, 15)
const car: MovedCar = { id: 'c1', at: ORIGIN, parkedAt: NOW - 30 * H, deadline: NOW + 20 * H }

const base = (over: Partial<MovedInput> = {}): MovedInput => ({
  car,
  now: NOW,
  lastSeen: NOW - 2 * H,
  openDrive: null,
  driving: false,
  dismissed: [],
  ...over,
})

describe('carMovedAsk', () => {
  it('says nothing when nothing points to a move', () => {
    expect(carMovedAsk(base())).toBeNull()
  })

  it('says nothing for a phone far from the car but not driving (at work)', () => {
    // drivingAway is false for a still phone far away; the ask follows from it.
    const fixes: Fix[] = [
      { at: p(5000, 3000), t: NOW - 6000, speed: 0 },
      { at: p(5002, 3000), t: NOW, speed: 0.3 },
    ]
    expect(drivingAway(car.at, fixes)).toBe(false)
    expect(carMovedAsk(base({ driving: drivingAway(car.at, fixes) }))).toBeNull()
  })

  it('asks when the phone is driving far from the car', () => {
    expect(carMovedAsk(base({ driving: true }))).toBe('driving')
  })

  it('asks when the move time passed while the app was closed', () => {
    const late = { ...car, deadline: NOW - H }
    expect(carMovedAsk(base({ car: late, lastSeen: NOW - 3 * H }))).toBe('late')
  })

  it('does not ask about a move time the app was open after', () => {
    const late = { ...car, deadline: NOW - H }
    expect(carMovedAsk(base({ car: late, lastSeen: NOW - 30 * 60_000 }))).toBeNull()
  })

  it('does not ask about a move time without knowing when the app was last open', () => {
    const late = { ...car, deadline: NOW - H }
    expect(carMovedAsk(base({ car: late, lastSeen: null }))).toBeNull()
  })

  it('does not ask about a spot saved after the app was last open (saved during a sweep, say)', () => {
    const fresh = { ...car, parkedAt: NOW - 5 * 60_000, deadline: NOW - 60_000 }
    expect(carMovedAsk(base({ car: fresh, lastSeen: NOW - 3 * H }))).toBeNull()
  })

  it('does not ask about a car with no move time', () => {
    expect(carMovedAsk(base({ car: { ...car, deadline: null }, lastSeen: NOW - 50 * H }))).toBeNull()
  })

  describe('an unfinished drive', () => {
    const drive = (over: Partial<OpenDrive> = {}): OpenDrive => ({
      startedAt: NOW - 2 * H,
      carId: car.id,
      faces: [],
      ...over,
    })

    it('asks when a drive from this car never ended and there is no spot to suggest', () => {
      expect(carMovedAsk(base({ openDrive: drive() }))).toBe('drive')
    })

    it('asks about a drive too old for "Did you park on X?"', () => {
      const old = drive({ startedAt: NOW - OPEN_DRIVE_MAX_MS - H, park: { at: p(800), since: NOW - 19 * H } })
      expect(carMovedAsk(base({ openDrive: old }))).toBe('drive')
    })

    it('leaves it to "Did you park on X?" when the drive noticed a spot', () => {
      const parked = drive({ park: { at: p(800), since: NOW - H } })
      expect(carMovedAsk(base({ openDrive: parked }))).toBeNull()
    })

    it('ignores a drive from another car', () => {
      expect(carMovedAsk(base({ openDrive: drive({ carId: 'old' }) }))).toBeNull()
    })

    it('ignores a drive from before this car was parked', () => {
      expect(carMovedAsk(base({ openDrive: drive({ startedAt: car.parkedAt - H }) }))).toBeNull()
    })

    it('comes first when there are several signs', () => {
      const late = { ...car, deadline: NOW - H }
      expect(carMovedAsk(base({ car: late, lastSeen: NOW - 3 * H, openDrive: drive(), driving: true }))).toBe('drive')
    })
  })

  describe('after "No, it’s still there"', () => {
    it('stays quiet about the same move time', () => {
      const late = { ...car, deadline: NOW - H }
      const dismissed = [{ carId: car.id, reason: 'late' as const, at: NOW - 10 * 60_000, deadline: late.deadline }]
      expect(carMovedAsk(base({ car: late, lastSeen: NOW - 3 * H, dismissed }))).toBeNull()
    })

    it('asks again about a later move time', () => {
      const late = { ...car, deadline: NOW - H }
      const dismissed = [{ carId: car.id, reason: 'late' as const, at: NOW - 30 * H, deadline: NOW - 26 * H }]
      expect(carMovedAsk(base({ car: late, lastSeen: NOW - 3 * H, dismissed }))).toBe('late')
    })

    it('stays quiet about driving for a while, then asks again', () => {
      const at = NOW - H
      const dismissed = [{ carId: car.id, reason: 'driving' as const, at, deadline: car.deadline }]
      expect(carMovedAsk(base({ driving: true, dismissed }))).toBeNull()
      expect(carMovedAsk(base({ driving: true, dismissed, now: at + DRIVING_QUIET_MS + 1 }))).toBe('driving')
    })

    it('only covers that car', () => {
      const dismissed = [{ carId: 'other', reason: 'driving' as const, at: NOW, deadline: null }]
      expect(carMovedAsk(base({ driving: true, dismissed }))).toBe('driving')
    })

    it('stays quiet about that drive', () => {
      const dismissed = [{ carId: car.id, reason: 'drive' as const, at: NOW, deadline: car.deadline }]
      const openDrive = { startedAt: NOW - 2 * H, carId: car.id, faces: [] }
      expect(carMovedAsk(base({ openDrive, dismissed }))).toBeNull()
    })
  })
})

describe('drivingAway', () => {
  it('needs a fix', () => {
    expect(drivingAway(car.at, [])).toBe(false)
  })

  it('uses the phone’s own speed', () => {
    expect(drivingAway(car.at, [{ at: p(FAR_M + 100), t: NOW, speed: 11 }])).toBe(true)
  })

  it('works speed out from fixes a few seconds apart', () => {
    const fixes: Fix[] = [
      { at: p(1000), t: NOW - 5000, speed: null },
      { at: p(1060), t: NOW, speed: null },
    ]
    expect(drivingAway(car.at, fixes)).toBe(true)
  })

  it('does not count driving right by the car', () => {
    expect(drivingAway(car.at, [{ at: p(80), t: NOW, speed: 9 }])).toBe(false)
  })

  it('does not count walking far from the car', () => {
    const fixes: Fix[] = [
      { at: p(1000), t: NOW - 5000, speed: null },
      { at: p(1007), t: NOW, speed: null },
    ]
    expect(drivingAway(car.at, fixes)).toBe(false)
  })

  it('does not work speed out across a long gap', () => {
    const fixes: Fix[] = [
      { at: p(0), t: NOW - 10 * 60_000, speed: null },
      { at: p(3000), t: NOW, speed: null },
    ]
    expect(drivingAway(car.at, fixes)).toBe(false)
  })
})
