import { describe, expect, it } from 'vitest'
import type { LngLat } from '../src/engine/geo.ts'
import {
  forgottenSpot,
  guessFace,
  newParkWatch,
  OPEN_DRIVE_MAX_MS,
  speedOf,
  STILL_MS,
  watchPark,
  type Fix,
  type OpenDrive,
  type ParkSignal,
} from '../src/engine/parkGuess.ts'
import { gridDataset } from './fixture.ts'

const LAT0 = 40.67
const M_LNG = 1 / (111_320 * Math.cos((LAT0 * Math.PI) / 180))
const M_LAT = 1 / 110_540
/** A point `x` m east and `y` m north of the grid's corner (node 0). */
const pt = (x: number, y: number): LngLat => [-73.98 + x * M_LNG, LAT0 + y * M_LAT]

/** Runs fixes (one a second, no phone speed) through a watch; returns the first signal. */
function run(path: LngLat[], start = 0): ParkSignal | null {
  let w = newParkWatch()
  for (let i = 0; i < path.length; i++) {
    const r = watchPark(w, { at: path[i], t: start + i * 1000 })
    w = r.watch
    if (r.park) return r.park
  }
  return null
}

/** `n` one-second fixes from a to b in a straight line. */
const line = (a: LngLat, b: LngLat, n: number): LngLat[] =>
  Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n])
const stay = (p: LngLat, seconds: number): LngLat[] => Array.from({ length: seconds }, () => p)

describe('watchPark', () => {
  it('works out speed from the fix before when the phone gives none', () => {
    const a: Fix = { at: pt(0, 0), t: 0 }
    expect(speedOf({ at: pt(10, 0), t: 1000 }, a)).toBeCloseTo(10, 0)
    expect(speedOf({ at: pt(10, 0), t: 1000, speed: 3 }, a)).toBe(3)
    // A long gap is the app being in the background: no speed from that.
    expect(speedOf({ at: pt(10, 0), t: 60_000 }, a)).toBeNull()
  })

  it('says parked after driving and then staying put', () => {
    const drive = line(pt(0, 0), pt(200, 0), 20) // 10 m/s
    const park = run([...drive, ...stay(pt(200, 0), STILL_MS / 1000 + 2)])
    expect(park?.why).toBe('still')
    expect(park?.at).toEqual(pt(200, 0))
  })

  it('sits out a red light', () => {
    const drive = line(pt(0, 0), pt(200, 0), 20)
    const light = stay(pt(200, 0), 60)
    const on = line(pt(200, 0), pt(400, 0), 20)
    expect(run([...drive, ...light, ...on])).toBeNull()
  })

  it('says parked sooner when the driver walks away from the car', () => {
    const drive = line(pt(0, 0), pt(200, 0), 20)
    const stop = stay(pt(200, 0), 15)
    const walk = line(pt(200, 0), pt(200, 60), 45) // about 1.3 m/s
    const park = run([...drive, ...stop, ...walk])
    expect(park?.why).toBe('walked')
    expect(park?.at).toEqual(pt(200, 0))
  })

  it('never says parked without driving first', () => {
    expect(run([...stay(pt(0, 0), 200), ...line(pt(0, 0), pt(0, 80), 60)])).toBeNull()
  })

  it('takes a car creeping in traffic for driving, not walking away', () => {
    const drive = line(pt(0, 0), pt(200, 0), 20)
    // A short stop, then 2 m/s, then on at speed.
    const creep = [...stay(pt(200, 0), 5), ...line(pt(200, 0), pt(230, 0), 15), ...line(pt(230, 0), pt(400, 0), 17)]
    expect(run([...drive, ...creep])).toBeNull()
  })

  it('waits for more driving before saying parked again', () => {
    let w = newParkWatch()
    const fixes = [...line(pt(0, 0), pt(200, 0), 20), ...stay(pt(200, 0), 200)]
    let signals = 0
    fixes.forEach((at, i) => {
      const r = watchPark(w, { at, t: i * 1000 })
      w = r.watch
      if (r.park) signals++
    })
    expect(signals).toBe(1)
  })
})

describe('guessFace', () => {
  const ds = gridDataset()

  it('picks the nearest block', () => {
    // 4 m north of A St (segment 0), between nodes 0 and 1.
    expect(guessFace(ds, pt(50, 4))?.segment).toBe(0)
  })

  it('prefers a block the drive offered over one a few meters nearer', () => {
    // 6 m north of A St and 14 m from 1 Ave (segment 6); the drive offered 1 Ave's east side.
    const at = pt(14, 6)
    expect(guessFace(ds, at)?.segment).toBe(0)
    expect(guessFace(ds, at, ['6R'])?.id).toBe('6R')
  })

  it('ignores an offered block that is far away', () => {
    expect(guessFace(ds, pt(50, 4), ['11L'])?.segment).toBe(0)
  })

  it('gives up away from every street', () => {
    expect(guessFace(ds, pt(50, -300))).toBeNull()
  })
})

describe('forgottenSpot', () => {
  const now = 1_000_000_000
  const base: OpenDrive = { startedAt: now - 3600_000, carId: 'old', faces: [] }

  it('asks about the spot it noticed', () => {
    const d = { ...base, park: { at: pt(1, 1), since: now - 1800_000 }, last: { at: pt(9, 9), t: now, speed: 1 } }
    expect(forgottenSpot(d, 'old', now)).toEqual({ at: pt(1, 1), since: now - 1800_000, near: pt(1, 1) })
  })

  it('falls back to the last place it saw the phone, if it was not driving then', () => {
    expect(forgottenSpot({ ...base, last: { at: pt(2, 2), t: now - 60_000, speed: 0.5 } }, 'old', now)?.at).toEqual(
      pt(2, 2),
    )
    // Last seen at speed: ask, with no block picked, looking where the phone was last seen.
    expect(forgottenSpot({ ...base, last: { at: pt(2, 2), t: now - 60_000, speed: 12 } }, 'old', now)).toEqual({
      at: null,
      since: now - 60_000,
      near: pt(2, 2),
    })
  })

  it('says nothing once a spot was saved since, when stale, or with no GPS at all', () => {
    const d = { ...base, park: { at: pt(1, 1), since: now } }
    expect(forgottenSpot(d, 'new', now)).toBeNull()
    expect(forgottenSpot(d, 'old', base.startedAt + OPEN_DRIVE_MAX_MS + 1)).toBeNull()
    expect(forgottenSpot(base, 'old', now)).toBeNull()
    expect(forgottenSpot(null, null, now)).toBeNull()
  })
})
