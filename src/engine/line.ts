import { haversineMeters, type LngLat } from './geo.ts'

/** The part of a line between two distances along it, in meters. */
export function sliceLine(line: LngLat[], fromM: number, toM: number): LngLat[] {
  const out: LngLat[] = []
  let walked = 0
  const lerp = (a: LngLat, b: LngLat, t: number): LngLat => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const d = haversineMeters(a, b)
    const lo = walked
    const hi = walked + d
    walked = hi
    if (hi < fromM || d === 0) continue
    if (!out.length) out.push(lerp(a, b, Math.max(0, (fromM - lo) / d)))
    if (hi >= toM) {
      out.push(lerp(a, b, (toM - lo) / d))
      break
    }
    out.push(b)
  }
  return out
}

/** Where `p` falls along a polyline, searching from `minM` on: meters along, and meters off the line. */
export function locateOnLine(
  line: LngLat[],
  p: LngLat,
  minM: number,
  maxM = Infinity,
): { alongM: number; offM: number } | null {
  let walked = 0
  let best: { alongM: number; offM: number } | null = null
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180)
  const ky = 110_540
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const d = haversineMeters(a, b)
    if (walked > maxM) break
    if (walked + d >= minM && d > 0) {
      const ax = (a[0] - p[0]) * kx
      const ay = (a[1] - p[1]) * ky
      const bx = (b[0] - p[0]) * kx
      const by = (b[1] - p[1]) * ky
      const t = Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
      const off = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay))
      if (!best || off < best.offM - 1) best = { alongM: walked + t * d, offM: off }
    }
    walked += d
  }
  return best
}

/** Compass bearing (0 = north, 90 = east) of the line at `m` meters along it. */
export function bearingAt(line: LngLat[], m: number): number {
  let walked = 0
  for (let i = 1; i < line.length; i++) {
    const d = haversineMeters(line[i - 1], line[i])
    if (d > 0.5 && walked + d >= m) return bearing(line[i - 1], line[i])
    walked += d
  }
  return line.length > 1 ? bearing(line.at(-2)!, line.at(-1)!) : 0
}

export function bearing(a: LngLat, b: LngLat): number {
  const x = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180)
  const y = b[1] - a[1]
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360
}

export type Turn = 'left' | 'right' | 'straight' | 'uturn'

/** The turn from heading `from` to heading `to`. */
export function turnBetween(from: number, to: number): Turn {
  const delta = ((to - from + 540) % 360) - 180
  if (Math.abs(delta) < 35) return 'straight'
  if (Math.abs(delta) > 150) return 'uturn'
  return delta > 0 ? 'right' : 'left'
}

/**
 * How far along `line` you can draw from `fromM` before it runs into a part already drawn: within `nearM` of an
 * earlier point (a crossing, or the same street driven again). Points closer than `gapM` along the line don't count,
 * so a corner or the line itself isn't a collision. Returns `maxM` (or the line's end) when it never does.
 */
export function clearUntil(line: LngLat[], fromM: number, maxM: number, nearM = 20, gapM = 60, stepM = 5): number {
  // Sample the line every stepM meters in a flat local frame (meters), which is plenty for a neighborhood.
  const lat0 = line[0]?.[1] ?? 0
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110_540
  const pts: { m: number; x: number; y: number }[] = []
  let walked = 0
  let nextM = fromM
  for (let i = 1; i < line.length && nextM <= maxM; i++) {
    const a = line[i - 1]
    const b = line[i]
    const d = haversineMeters(a, b)
    while (d > 0 && nextM <= walked + d && nextM <= maxM) {
      const t = (nextM - walked) / d
      const lng = a[0] + (b[0] - a[0]) * t
      const lat = a[1] + (b[1] - a[1]) * t
      const p = { m: nextM, x: lng * kx, y: lat * ky }
      for (const q of pts) {
        if (p.m - q.m < gapM) break
        if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 < nearM * nearM) return p.m
      }
      pts.push(p)
      nextM += stepM
    }
    walked += d
  }
  return Math.min(maxM, walked)
}

/**
 * Split the line from `fromM` into layers that never overlap themselves: each ends where the line would run into its
 * own earlier part, and the next starts there. Drawn in order, later layers pass over earlier ones.
 */
export function overpassLayers(line: LngLat[], fromM: number, toM: number, minM = 60): [number, number][] {
  const out: [number, number][] = []
  let at = fromM
  while (at < toM - 1) {
    const end = Math.max(at + minM, clearUntil(line, at, toM))
    out.push([at, Math.min(end, toM)])
    at = end
  }
  return out
}
