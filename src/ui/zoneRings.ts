import { haversineMeters, type LngLat } from '../engine/geo.ts'
import type { Dataset } from '../engine/types.ts'
import type { WalkInfo, Zone, ZoneLimits } from '../engine/zones.ts'
import { ZONE_COLOR } from './colors.ts'

export type ZoneRing = { zone: Zone; innerM: number; outerM: number; color: string; opacity: number }

/** How see-through each band is: subtle, a little stronger close to home. */
const OPACITY: Record<string, number> = { green: 0.13, yellow: 0.09, red: 0.06 }

/** Longest walk the zone editor offers, in minutes. */
export const MAX_ZONE_MIN = 25

/**
 * How far from home, in a straight line, each walk time reaches: entry m is the reach of an m-minute walk, taken as the
 * 85th percentile distance of curbs within it (past the odd detour, short of curbs only reached by a lucky diagonal).
 * Never shrinks as m grows. Lets a ring on the map stand for a walk time and back.
 */
export function reachTable(ds: Dataset, walk: Map<string, WalkInfo>, home: LngLat): number[] {
  const mid = (seg: number): LngLat => {
    const n = ds.segments[seg].nodes
    const a = ds.nodes[n[0]]
    const b = ds.nodes[n[n.length - 1]]
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  const faces = ds.blockFaces
    .map((f) => ({ min: walk.get(f.id)?.minutes ?? Infinity, d: haversineMeters(home, mid(f.segment)) }))
    .filter((f) => isFinite(f.min))
  const table = [0]
  for (let m = 1; m <= MAX_ZONE_MIN; m++) {
    const d = faces
      .filter((f) => f.min <= m)
      .map((f) => f.d)
      .sort((a, b) => a - b)
    table.push(Math.max(table[m - 1], d.length ? d[Math.floor(d.length * 0.85)] : 0))
  }
  return table
}

/** The walk time, in whole minutes, whose reach is closest to a ring of this radius. */
export function minutesForRadius(table: number[], radiusM: number): number {
  let best = 1
  for (let m = 1; m < table.length; m++) if (Math.abs(table[m] - radiusM) < Math.abs(table[best] - radiusM)) best = m
  return best
}

/**
 * Soft bands around home, one per walk zone (green, then yellow, then red), sized from real walk times. Street grids and
 * the park make the true shape lumpy; this is a glance, not a boundary. Red is always shown, so the map always reads as
 * three ranges.
 */
export function zoneRings(table: number[], limits: ZoneLimits): ZoneRing[] {
  const rings: ZoneRing[] = []
  let inner = 0
  for (const zone of ['green', 'yellow', 'red'] as const) {
    const outer = Math.max(inner, table[Math.min(limits[zone], table.length - 1)] ?? 0)
    if (outer > inner)
      rings.push({ zone, innerM: inner, outerM: outer, color: ZONE_COLOR[zone], opacity: OPACITY[zone] })
    inner = outer
  }
  return rings
}

/** The gradient both the map image and the zone editor draw: offsets as a fraction of `glowRadius(rings)`. */
export function glowStops(rings: ZoneRing[]): { at: number; color: string; opacity: number }[] {
  const R = glowRadius(rings)
  const last = rings.at(-1)!
  const stops = [{ at: 0, color: rings[0].color, opacity: rings[0].opacity }]
  // Each color is purest in the middle of its band and blends into its neighbors across the edges.
  for (const r of rings) {
    const mid = r.innerM === 0 ? r.outerM * 0.55 : (r.innerM + r.outerM) / 2
    stops.push({ at: Math.min(1, mid / R), color: r.color, opacity: r.opacity })
  }
  stops.push({ at: Math.min(1, last.outerM / R), color: last.color, opacity: last.opacity * 0.6 })
  stops.push({ at: 1, color: last.color, opacity: 0 })
  return stops
}

export const glowRadius = (rings: ZoneRing[]) => rings.at(-1)!.outerM * 1.25

/**
 * The rings as one image: a radial gradient that is green around home, turns yellow across the yellow band, red across
 * the red band, and fades out past it. Colors meet at band edges instead of stopping there.
 */
export function zoneGlow(
  home: LngLat,
  rings: ZoneRing[],
): { url: string; coordinates: [LngLat, LngLat, LngLat, LngLat] } {
  const R = glowRadius(rings)
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  for (const st of glowStops(rings)) g.addColorStop(st.at, rgba(st.color, st.opacity))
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

export const rgba = (hex: string, a: number) =>
  `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})` // ds-allow: converts a token hex for the map
