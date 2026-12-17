import proj4 from 'proj4'
import type { LngLat } from '../../src/engine/geo.ts'
import { EPSG_2263 } from './config.ts'

const toWgs = proj4(EPSG_2263, 'EPSG:4326')

export function statePlaneToLngLat(x: number, y: number): LngLat {
  const [lng, lat] = toWgs.forward([x, y])
  return [lng, lat]
}

export function lngLatToStatePlane(p: LngLat): [number, number] {
  const [x, y] = toWgs.inverse(p)
  return [x, y]
}

/** Ray-casting point-in-polygon on lng/lat. */
export function pointInPolygon(p: LngLat, poly: LngLat[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Bounding box [minLng, minLat, maxLng, maxLat], padded by roughly `padMeters`. */
export function bbox(poly: LngLat[], padMeters = 0): [number, number, number, number] {
  const dLat = padMeters / 111_320
  const dLng = padMeters / (111_320 * Math.cos((40.67 * Math.PI) / 180))
  const lngs = poly.map((p) => p[0])
  const lats = poly.map((p) => p[1])
  return [Math.min(...lngs) - dLng, Math.min(...lats) - dLat, Math.max(...lngs) + dLng, Math.max(...lats) + dLat]
}
