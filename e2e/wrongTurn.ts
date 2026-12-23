import type { LngLat } from '../src/engine/geo.ts'

/**
 * The wrong turn in e2e/smoke.spec.ts, shared with tests/wrongTurnLine.test.ts. That test plans the same drive on the
 * committed tiles and fails when new street data makes the route follow this line: then the e2e test would wait on an
 * "Off the route" that rightly never comes. Pick a new end if it does.
 */

/** Home in the wrong-turn test: near 6th Avenue and Union Street. */
export const WRONG_TURN_HOME: LngLat = [-73.9795, 40.6748]
/** Where the browser's GPS starts (playwright.config.ts): 6th Ave near Union St, on the route's first block. */
export const WRONG_TURN_FROM: LngLat = [-73.9787, 40.6752]
/** Straight south about 700 m, toward 5th St: away from every block the drive from home covers. */
export const WRONG_TURN_TO: LngLat = [-73.9787, 40.6689]
/** When the e2e tests run (the fixed clock in smoke.spec.ts), which decides the route. */
export const WRONG_TURN_AT = '2027-01-05T08:00:00-05:00'
