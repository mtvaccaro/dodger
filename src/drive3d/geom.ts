import { PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'

/** Local flat coordinates in meters: x east, y north, from the middle of Park Slope (good to well under 1% across the covered area). */
export type XY = [number, number]

const KX = 111_320 * Math.cos((PARK_SLOPE_CENTER[1] * Math.PI) / 180)
const KY = 110_540

export const toXY = (p: LngLat): XY => [(p[0] - PARK_SLOPE_CENTER[0]) * KX, (p[1] - PARK_SLOPE_CENTER[1]) * KY]
export const fromXY = (p: XY): LngLat => [PARK_SLOPE_CENTER[0] + p[0] / KX, PARK_SLOPE_CENTER[1] + p[1] / KY]

/** A polyline with cumulative lengths, for points and directions at a distance along it. */
export class Line {
  readonly pts: XY[]
  readonly cum: number[]
  readonly length: number

  constructor(pts: XY[]) {
    this.pts = pts
    this.cum = [0]
    for (let i = 1; i < pts.length; i++)
      this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    this.length = this.cum.at(-1) ?? 0
  }

  private index(m: number): number {
    let lo = 0
    let hi = this.cum.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.cum[mid] <= m) lo = mid
      else hi = mid
    }
    return lo
  }

  /** Point and unit direction at `m` meters along (clamped to the line). */
  at(m: number): { p: XY; t: XY } {
    const n = this.pts.length
    if (n < 2) return { p: this.pts[0] ?? [0, 0], t: [0, 1] }
    const mm = Math.max(0, Math.min(this.length, m))
    const i = Math.min(this.index(mm), n - 2)
    const a = this.pts[i]
    const b = this.pts[i + 1]
    const d = this.cum[i + 1] - this.cum[i] || 1
    const f = (mm - this.cum[i]) / d
    const t: XY = [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
    return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], t }
  }

  /** The vertices between two distances, with the cut points at each end. */
  slice(from: number, to: number): XY[] {
    const lo = Math.max(0, from)
    const hi = Math.min(this.length, to)
    if (hi <= lo) return []
    const out: XY[] = [this.at(lo).p]
    for (let i = 1; i < this.pts.length - 1; i++) if (this.cum[i] > lo && this.cum[i] < hi) out.push(this.pts[i])
    out.push(this.at(hi).p)
    return out
  }
}

/** Left-hand unit normal of a direction. */
export const leftOf = (t: XY): XY => [-t[1], t[0]]

/** Per-vertex left normals of a polyline, mitered at the corners (capped so sharp bends don't spike). */
export function vertexNormals(pts: XY[]): XY[] {
  const n = pts.length
  const seg: XY[] = []
  for (let i = 1; i < n; i++) {
    const dx = pts[i][0] - pts[i - 1][0]
    const dy = pts[i][1] - pts[i - 1][1]
    const d = Math.hypot(dx, dy) || 1
    seg.push(leftOf([dx / d, dy / d]))
  }
  return pts.map((_, i) => {
    const a = seg[Math.max(0, i - 1)]
    const b = seg[Math.min(seg.length - 1, i)]
    const mx = a[0] + b[0]
    const my = a[1] + b[1]
    const ml = Math.hypot(mx, my) || 1
    const m: XY = [mx / ml, my / ml]
    const cos = m[0] * b[0] + m[1] * b[1]
    const k = 1 / Math.max(0.5, cos)
    return [m[0] * k, m[1] * k]
  })
}

/** Small deterministic hash in [0, 1), for stable per-building variety. */
export function hash01(...xs: number[]): number {
  let h = 2166136261
  for (const x of xs) {
    h ^= Math.floor(x * 1000)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 100_000) / 100_000
}

/** Shortest distance from a point to a polyline. */
export function distToLine(line: Line, q: XY): number {
  let best = Infinity
  const pts = line.pts
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]
    const dx = pts[i][0] - ax
    const dy = pts[i][1] - ay
    const l2 = dx * dx + dy * dy
    const t = l2 ? Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / l2)) : 0
    best = Math.min(best, Math.hypot(q[0] - ax - t * dx, q[1] - ay - t * dy))
  }
  return best
}
