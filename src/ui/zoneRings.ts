import { haversineMeters, type LngLat } from '../engine/geo.ts'
import type { Dataset } from '../engine/types.ts'
import type { WalkInfo, Zone, ZoneLimits } from '../engine/zones.ts'
import { ZONE_COLOR } from './colors.ts'

export type ZoneRing = { zone: Zone; innerM: number; outerM: number; color: string; opacity: number }

/** How see-through each band is: subtle, a little stronger close to home. */
const OPACITY: Record<string, number> = { green: 0.22, yellow: 0.17, red: 0.13 }

/**
 * Soft bands around home, one per walk zone (green, then yellow, then red), sized from real walk times: each reaches as
 * far, in a straight line, as most curbs inside that zone. Street grids and the park make the true shape lumpy; this is
 * a glance, not a boundary. Red is always shown, so the map always reads as three ranges.
 */
export function zoneRings(ds: Dataset, walk: Map<string, WalkInfo>, home: LngLat, limits: ZoneLimits): ZoneRing[] {
  const mid = (seg: number): LngLat => {
    const n = ds.segments[seg].nodes
    const a = ds.nodes[n[0]]
    const b = ds.nodes[n[n.length - 1]]
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  const reach = (limit: number) => {
    const d = ds.blockFaces
      .filter((f) => (walk.get(f.id)?.minutes ?? Infinity) <= limit)
      .map((f) => haversineMeters(home, mid(f.segment)))
      .sort((a, b) => a - b)
    // The 85th percentile: past the odd detour, short of curbs only reached by a lucky diagonal.
    return d.length ? d[Math.floor(d.length * 0.85)] : 0
  }
  const rings: ZoneRing[] = []
  let inner = 0
  for (const zone of ['green', 'yellow', 'red'] as const) {
    const outer = Math.max(inner, reach(limits[zone]))
    if (outer > inner)
      rings.push({ zone, innerM: inner, outerM: outer, color: ZONE_COLOR[zone], opacity: OPACITY[zone] })
    inner = outer
  }
  return rings
}

/**
 * The rings as one image: a radial gradient that is green around home, turns yellow across the yellow band, red across
 * the red band, and fades out past it. Colors meet at band edges instead of stopping there.
 */
export function zoneGlow(
  home: LngLat,
  rings: ZoneRing[],
): { url: string; coordinates: [LngLat, LngLat, LngLat, LngLat] } {
  const outer = rings.at(-1)!.outerM
  const R = outer * 1.25
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  const rgba = (hex: string, a: number) =>
    `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`
  g.addColorStop(0, rgba(rings[0].color, rings[0].opacity))
  // Each color is purest in the middle of its band and blends into its neighbors across the edges.
  for (const r of rings) {
    const mid = r.innerM === 0 ? r.outerM * 0.55 : (r.innerM + r.outerM) / 2
    g.addColorStop(Math.min(1, mid / R), rgba(r.color, r.opacity))
  }
  g.addColorStop(Math.min(1, outer / R), rgba(rings.at(-1)!.color, rings.at(-1)!.opacity * 0.6))
  g.addColorStop(1, rgba(rings.at(-1)!.color, 0))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const dLat = R / 110_540
  const dLng = R / (111_320 * Math.cos((home[1] * Math.PI) / 180))
  const [x, y] = home
  return {
    url: canvas.toDataURL(),
    coordinates: [
      [x - dLng, y + dLat],
      [x + dLng, y + dLat],
      [x + dLng, y - dLat],
      [x - dLng, y - dLat],
    ],
  }
}
