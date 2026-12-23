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

/**
 * Land made of several rings (a borough and its islands, or every covered borough), indexed on a 200 m grid so
 * "inside?" and "within a few meters of the edge?" cost a few edges, not every edge of the city. Rings must not
 * overlap; a point counts as inside when it's inside any ring.
 */
export type AreaIndex = {
  rings: LngLat[][]
  contains(p: LngLat): boolean
  /** Whether p is within `m` meters of any ring's edge (m up to CELL_M). */
  nearEdge(p: LngLat, m: number): boolean
}

const AKX = 84_300
const AKY = 110_540
const CELL_M = 200

export function areaIndex(rings: LngLat[][]): AreaIndex {
  type Edge = [number, number, number, number] // x0, y0, x1, y1 in meters
  const edges: Edge[] = []
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      edges.push([r[j][0] * AKX, r[j][1] * AKY, r[i][0] * AKX, r[i][1] * AKY])
  // Edges by grid cell (for distance) and by horizontal band (for ray casting).
  const cells = new Map<string, number[]>()
  const bands = new Map<number, number[]>()
  edges.forEach(([x0, y0, x1, y1], k) => {
    for (let cy = Math.floor(Math.min(y0, y1) / CELL_M); cy <= Math.floor(Math.max(y0, y1) / CELL_M); cy++) {
      ;(bands.get(cy) ?? bands.set(cy, []).get(cy)!).push(k)
      for (let cx = Math.floor(Math.min(x0, x1) / CELL_M); cx <= Math.floor(Math.max(x0, x1) / CELL_M); cx++) {
        const key = `${cx},${cy}`
        ;(cells.get(key) ?? cells.set(key, []).get(key)!).push(k)
      }
    }
  })
  return {
    rings,
    contains(p) {
      const px = p[0] * AKX
      const py = p[1] * AKY
      let inside = false
      for (const k of bands.get(Math.floor(py / CELL_M)) ?? []) {
        const [xj, yj, xi, yi] = edges[k]
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
      }
      return inside
    },
    nearEdge(p, m) {
      const px = p[0] * AKX
      const py = p[1] * AKY
      const seen = new Set<number>()
      for (let cx = Math.floor((px - m) / CELL_M); cx <= Math.floor((px + m) / CELL_M); cx++)
        for (let cy = Math.floor((py - m) / CELL_M); cy <= Math.floor((py + m) / CELL_M); cy++)
          for (const k of cells.get(`${cx},${cy}`) ?? []) {
            if (seen.has(k)) continue
            seen.add(k)
            const [ax, ay, bx, by] = edges[k]
            const dx = bx - ax
            const dy = by - ay
            const l2 = dx * dx + dy * dy
            const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
            if (Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= m) return true
          }
      return false
    },
  }
}
