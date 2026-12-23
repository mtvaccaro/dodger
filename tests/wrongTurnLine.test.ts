import { describe, expect, it } from 'vitest'
import { WRONG_TURN_AT, WRONG_TURN_FROM, WRONG_TURN_HOME, WRONG_TURN_TO } from '../e2e/wrongTurn.ts'
import { Calendar } from '../src/engine/calendar.ts'
import type { LngLat } from '../src/engine/geo.ts'
import { locateOnLine } from '../src/engine/line.ts'
import { markNoSweepAreas } from '../src/engine/noSweep.ts'
import { ON_ROUTE_M } from '../src/engine/reroute.ts'
import { CAR_CURB_M } from '../src/engine/car.ts'
import { DEFAULT_ROUTE, buildDriveGraph, planRoute } from '../src/engine/router.ts'
import { buildWalkGraph, computeWalkZones } from '../src/engine/zones.ts'
import { readTiles } from '../scripts/build-data/tiles.ts'

// The e2e wrong turn (e2e/smoke.spec.ts) only tests rerouting if it really leaves the route. The route depends on the
// street data, so check the line against the route the app plans on the committed tiles. After PR #84's five-borough
// data, the old line (north to 4th Ave and Bergen) ran along the route's later blocks for its first 340 m, which the app
// rightly counts as progress, and the e2e test timed out waiting for "Off the route".
describe('the e2e wrong turn', () => {
  const zones = { green: 5, yellow: 9, red: 14 }
  const ds = readTiles({ near: [WRONG_TURN_HOME, WRONG_TURN_FROM] })
  markNoSweepAreas(ds)
  const walk = computeWalkZones(ds, WRONG_TURN_HOME, zones, buildWalkGraph(ds))
  const route = planRoute(
    ds,
    walk,
    new Calendar({ schoolHolidays: true, edits: {} }),
    // What Find a spot asks for (routeParams in src/ui/planner.ts, which tests can't import): longest stay, 15 minutes
    // of driving at 4.5 m/s.
    {
      ...DEFAULT_ROUTE,
      start: WRONG_TURN_FROM,
      startAt: new Date(WRONG_TURN_AT),
      carCurbM: CAR_CURB_M.sedan,
      includeRed: false,
      maxRouteM: 15 * 60 * 4.5,
    },
    buildDriveGraph(ds),
  )
  const offAt = (t: number) => {
    const p: LngLat = [
      WRONG_TURN_FROM[0] + (WRONG_TURN_TO[0] - WRONG_TURN_FROM[0]) * t,
      WRONG_TURN_FROM[1] + (WRONG_TURN_TO[1] - WRONG_TURN_FROM[1]) * t,
    ]
    return locateOnLine(route.polyline, p, 0)?.offM ?? Infinity
  }

  it('starts on the route, so the drive joins it', () => {
    expect(route.stops.length).toBeGreaterThan(0)
    expect(offAt(0)).toBeLessThan(ON_ROUTE_M)
  })

  it('leaves every block of the route within 100 m and stays well away from it', () => {
    // Anywhere on the route counts (the app also counts driving ahead to a later block as progress), with a margin
    // over ON_ROUTE_M for GPS on the way.
    const lengthM = Math.hypot(
      (WRONG_TURN_TO[0] - WRONG_TURN_FROM[0]) * 84_300,
      (WRONG_TURN_TO[1] - WRONG_TURN_FROM[1]) * 111_000,
    )
    for (let m = 100; m <= lengthM; m += 10) expect(offAt(m / lengthM), `${m} m along`).toBeGreaterThan(60)
  })
})
