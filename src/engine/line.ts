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
