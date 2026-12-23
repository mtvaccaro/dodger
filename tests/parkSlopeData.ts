// The street data the tests use: the committed tiles around Park Slope, as the app would load them there.
import { readTiles } from '../scripts/build-data/tiles.ts'
import type { LngLat } from '../src/engine/geo.ts'
import type { Dataset } from '../src/engine/types.ts'

/** Near 7th Avenue and Union Street. */
export const PARK_SLOPE_AT: LngLat = [-73.9776, 40.6728]

const cache = new Map<number, Dataset>()

/** Every tile within `radiusM` of Park Slope (default 2.5 km: Park Slope and its neighbors, as first covered). */
export function parkSlopeData(radiusM = 2500): Dataset {
  let ds = cache.get(radiusM)
  if (!ds) cache.set(radiusM, (ds = readTiles({ near: [PARK_SLOPE_AT], radiusM })))
  return ds
}
