/** Pure geometry helpers. No DOM or React imports anywhere in src/engine. */
export type LngLat = [lng: number, lat: number]

export const PARK_SLOPE_CENTER: LngLat = [-73.9795, 40.672]

const EARTH_RADIUS_M = 6_371_008.8

/** Great-circle distance in meters. */
export function haversineMeters(a: LngLat, b: LngLat): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b[1] - a[1])
  const dLng = toRad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}
