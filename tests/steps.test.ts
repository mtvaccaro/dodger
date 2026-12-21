import { describe, expect, it } from 'vitest'
import { Calendar } from '../src/engine/calendar.ts'
import { DEFAULT_ROUTE, planRoute } from '../src/engine/router.ts'
import { aimSide, curbHours, driveSteps, legAt, type Curb } from '../src/engine/steps.ts'
import { nyInstant } from '../src/engine/time.ts'
import { computeWalkZones } from '../src/engine/zones.ts'
import { gridDataset } from './fixture.ts'

const ZONES = { green: 5, yellow: 9, red: 14 }

function drive() {
  const ds = gridDataset()
  const walk = computeWalkZones(ds, ds.nodes[4], ZONES)
  const route = planRoute(ds, walk, new Calendar({ schoolHolidays: true }), {
    ...DEFAULT_ROUTE,
    start: ds.nodes[0],
    startAt: nyInstant(2027, 1, 25, 11 * 60),
    carCurbM: 6.4,
    minRunwayHours: 0,
  })
  return { ds, route, steps: driveSteps(route, ds, ZONES) }
}

describe('legAt', () => {
  it("shows the drive card's step, wherever the street view's car is (DODGER-34)", () => {
    const { steps } = drive()
    expect(steps.length).toBeGreaterThan(2)
    // The car simulated or located a few legs ahead: the card is still on stop 1, so the banner must be too.
    const ahead = steps[2].blockM + 1
    expect(legAt(steps, ahead).step).toBe(steps[2])
    expect(legAt(steps, ahead, 0).step).toBe(steps[0])
    expect(legAt(steps, 0, 1).step).toBe(steps[1])
  })

  it('keeps checking the block past its end until the guide moves on', () => {
    const { steps } = drive()
    const s = steps[0]
    expect(legAt(steps, s.blockM - 10, 0).checking).toBe(false)
    expect(legAt(steps, s.blockM, 0).checking).toBe(true)
    expect(legAt(steps, s.toM + 10, 0).checking).toBe(true)
    // Without the guide's step, a block driven past is done.
    expect(legAt(steps, s.toM + 1).step).not.toBe(s)
  })

  it('clamps a step index beyond the drive to its last leg', () => {
    const { steps } = drive()
    expect(legAt(steps, 0, steps.length + 3).step).toBe(steps.at(-1))
  })

  it("names the card's street in the banner: the last street driven is the block's own", () => {
    const { ds, steps } = drive()
    const name = new Map(ds.blockFaces.map((f) => [f.id, f.name]))
    for (const s of steps) expect(s.via.at(-1)).toBe(name.get(s.stops[0].faceId))
  })
})

describe('aimSide', () => {
  const now = new Date('2026-12-21T12:00:00Z')
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000)
  const legal = (side: 'left' | 'right', state: 'best' | 'look' | 'worse', h: number | null): Curb => ({
    side,
    faceId: side,
    state,
    score: 80,
    until: h === null ? null : at(h),
  })
  const out: Curb = { side: 'left', faceId: 'left', state: 'out', why: { why: 'checked' } }

  it('points to the side that stays legal at least a day longer', () => {
    expect(aimSide([legal('left', 'look', 20), legal('right', 'best', 60)], now)).toBe('right')
    expect(aimSide([legal('left', 'best', 20), legal('right', 'look', 90)], now)).toBe('right')
    expect(aimSide([legal('left', 'best', null), legal('right', 'look', 30)], now)).toBe('left')
  })

  it('stays quiet when the sides are about even', () => {
    expect(aimSide([legal('left', 'best', 40), legal('right', 'look', 50)], now)).toBeNull()
    expect(aimSide([legal('left', 'best', null), legal('right', 'look', null)], now)).toBeNull()
  })

  it('points to the best side when the other scored well below it', () => {
    expect(aimSide([legal('left', 'worse', 40), legal('right', 'best', 40)], now)).toBe('right')
  })

  it('has nothing to choose between with one legal side', () => {
    expect(aimSide([out, legal('right', 'best', 10)], now)).toBeNull()
  })

  it('counts hours left from now', () => {
    expect(curbHours(legal('left', 'best', 5), now)).toBe(5)
    expect(curbHours(legal('left', 'best', null), now)).toBe(Infinity)
    expect(curbHours(out, now)).toBeNull()
  })
})
