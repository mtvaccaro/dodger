import type { LngLat } from '../engine/geo.ts'
import type { BlockFace, Dataset } from '../engine/types.ts'

/**
 * Layout for the parked card's small map: streets around the car, drawn from the dataset so it works offline, with
 * street names placed so they don't overlap each other or the markers. With home set, the frame fits the car and home;
 * when home is too far for street names to stay readable, the map stays on the car and home is pinned to the edge in
 * its direction. Pure: no DOM, so it can be tested.
 */

type Pt = [number, number]

export type SpotLabel = { x: number; y: number; angle: number; text: string; major: boolean }

export type SpotLayout = {
  streets: { d: string; major: boolean }[]
  /** The car's side of its block, set off the centerline. */
  curb: string
  car: Pt
  /** Home in the frame, or pinned to its edge (`edge` is the direction to home, in degrees, when it is). */
  home: { at: Pt; edge: number | null } | null
  /** Where the home label goes: text-anchor start (right of the marker) or end (left of it). */
  homeLabel: { at: Pt; anchor: 'start' | 'end' } | null
  labels: SpotLabel[]
  streetWidth: number
}

/** Meters per pixel at the closest: about three Park Slope blocks across a phone-wide card. */
const MIN_M = 1.2
/** Closest zoom of all, for a home right by the car. */
const CLOSEST_M = 0.5
/** Pixels kept between the car and home markers' centers when zooming in allows it. */
const APART = 36
/** Past this, side-street names no longer fit, so a far home is pinned to the edge instead of fitted. */
const MAX_M = 6
/** Scale used when home is pinned to the edge. */
const FAR_M = 1.8
/** Room kept around the car and home: wider at the sides for the home label. */
const PAD_X = 48
const PAD_Y = 22
/** Home this close to the edge still counts as on the map. */
const INSIDE = 14
/** Inset of a home pinned to the edge, leaving room for its pointer. */
const EDGE = 28
const M_PER_LNG = 84_300
const M_PER_LAT = 110_540

export const LABEL_SIZE = 11
export const HOME_LABEL_SIZE = 12
/** Gabarito runs a little over half its size per character. */
const CHAR_W = 0.56

const SUFFIXES: [RegExp, string][] = [
  [/ Street$/, ' St'],
  [/ Avenue$/, ' Ave'],
  [/ Place$/, ' Pl'],
  [/ Parkway$/, ' Pkwy'],
  [/ Boulevard$/, ' Blvd'],
  [/ Road$/, ' Rd'],
  [/ Drive$/, ' Dr'],
  [/ Court$/, ' Ct'],
  [/ Southwest$/, ' SW'],
  [/ West$/, ' W'],
]

/** "Saint Marks Place" → "St Marks Pl", as on NYC street signs. */
export function shortStreet(name: string): string {
  let s = name.replace(/^Saint /, 'St ')
  for (const [re, to] of SUFFIXES) if (re.test(s)) return s.replace(re, to)
  return s
}

const isMajor = (name: string) => /(Avenue|Parkway|Boulevard)$|^Prospect Park (West|Southwest)$/.test(name)

export function textWidth(text: string, size: number) {
  return text.length * size * CHAR_W
}

/** A rectangle turned by `angle` degrees about its center. */
type Box = { c: Pt; hw: number; hh: number; angle: number }

function corners(b: Box): Pt[] {
  const r = (b.angle * Math.PI) / 180
  const ux: Pt = [Math.cos(r), Math.sin(r)]
  const uy: Pt = [-Math.sin(r), Math.cos(r)]
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => [b.c[0] + sx * b.hw * ux[0] + sy * b.hh * uy[0], b.c[1] + sx * b.hw * ux[1] + sy * b.hh * uy[1]])
}

/** Separating axis test for two turned rectangles. */
export function overlaps(a: Box, b: Box): boolean {
  const ca = corners(a)
  const cb = corners(b)
  for (const box of [a, b]) {
    const r = (box.angle * Math.PI) / 180
    for (const axis of [
      [Math.cos(r), Math.sin(r)],
      [-Math.sin(r), Math.cos(r)],
    ]) {
      const pa = ca.map((p) => p[0] * axis[0] + p[1] * axis[1])
      const pb = cb.map((p) => p[0] * axis[0] + p[1] * axis[1])
      if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false
    }
  }
  return true
}

/** Clips the line a→b to a rectangle (Liang–Barsky); null if it misses. */
function clip(a: Pt, b: Pt, x0: number, y0: number, x1: number, y1: number): [Pt, Pt] | null {
  let t0 = 0
  let t1 = 1
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  for (const [p, q] of [
    [-dx, a[0] - x0],
    [dx, x1 - a[0]],
    [-dy, a[1] - y0],
    [dy, y1 - a[1]],
  ]) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const t = q / p
    if (p < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return null
  }
  return [
    [a[0] + t0 * dx, a[1] + t0 * dy],
    [a[0] + t1 * dx, a[1] + t1 * dy],
  ]
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Upright text: angles kept within ±90°. */
function upright(deg: number) {
  if (deg > 90) return deg - 180
  if (deg <= -90) return deg + 180
  return deg
}

export function layoutSpotMap(
  ds: Dataset,
  face: BlockFace,
  at: LngLat,
  home: LngLat | null,
  w: number,
  h: number,
  homeText: string,
): SpotLayout {
  // Scale and center: fit car and home when that keeps names readable, otherwise stay on the car.
  let m = MIN_M
  let mid: LngLat = at
  if (home) {
    const dx = Math.abs(home[0] - at[0]) * M_PER_LNG
    const dy = Math.abs(home[1] - at[1]) * M_PER_LAT
    const need = Math.max(dx / Math.max(1, w - 2 * PAD_X), dy / Math.max(1, h - 2 * PAD_Y))
    if (need <= MAX_M) {
      // A home next to the car zooms in past the usual closest, so the two markers stay apart.
      m = Math.max(Math.min(MIN_M, Math.hypot(dx, dy) / APART), CLOSEST_M, need)
      mid = [(home[0] + at[0]) / 2, (home[1] + at[1]) / 2]
    } else m = FAR_M
  }
  const kx = M_PER_LNG / m
  const ky = M_PER_LAT / m
  const proj = ([lng, lat]: LngLat): Pt => [w / 2 + (lng - mid[0]) * kx, h / 2 - (lat - mid[1]) * ky]
  const inView = ([x, y]: Pt) => x > -40 && x < w + 40 && y > -40 && y < h + 40
  const line = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')

  const streets: SpotLayout['streets'] = []
  const visible: number[] = []
  ds.segments.forEach((sg, i) => {
    const pts = sg.nodes.map((n) => proj(ds.nodes[n]))
    if (!pts.some(inView) && !crosses(pts, w, h)) return
    visible.push(i)
    streets.push({ d: line(pts), major: isMajor(sg.name) })
  })
  // Avenues on top, so a side street never cuts across one.
  streets.sort((a, b) => Number(a.major) - Number(b.major))

  // The car's side of the street, set off the centerline toward its side.
  const sp = ds.segments[face.segment].nodes.map((n) => proj(ds.nodes[n]))
  const [ax, ay] = sp[0]
  const [bx, by] = sp.at(-1)!
  const len = Math.hypot(bx - ax, by - ay) || 1
  const k = (face.side === 'L' ? 1 : -1) * 5
  const curb = line(sp.map(([x, y]) => [x + ((by - ay) / len) * k, y + (-(bx - ax) / len) * k]))

  const car = proj(at)
  const taken: Box[] = [{ c: car, hw: 16, hh: 16, angle: 0 }]

  let homeOut: SpotLayout['home'] = null
  let homeLabel: SpotLayout['homeLabel'] = null
  if (home) {
    const hp = proj(home)
    const inside = hp[0] >= INSIDE && hp[0] <= w - INSIDE && hp[1] >= INSIDE && hp[1] <= h - INSIDE
    let pin = hp
    let edge: number | null = null
    if (!inside) {
      // Where the line from the car to home leaves the frame, inset so the marker stays whole.
      const hit = clip(car, hp, EDGE, EDGE, w - EDGE, h - EDGE)
      pin = hit ? hit[1] : [Math.min(w - EDGE, Math.max(EDGE, hp[0])), Math.min(h - EDGE, Math.max(EDGE, hp[1]))]
      edge = (Math.atan2(hp[1] - car[1], hp[0] - car[0]) * 180) / Math.PI
    }
    homeOut = { at: pin, edge }
    taken.push({ c: pin, hw: 15, hh: 15, angle: 0 })
    const tw = textWidth(homeText, HOME_LABEL_SIZE)
    const right = pin[0] + 18 + tw <= w - 4
    const left = pin[0] - 18 - tw >= 4
    const anchor = right && (!left || pin[0] <= w / 2) ? 'start' : 'end'
    const lx = anchor === 'start' ? pin[0] + 17 : pin[0] - 17
    homeLabel = { at: [lx, pin[1]], anchor }
    taken.push({
      c: [anchor === 'start' ? lx + tw / 2 : lx - tw / 2, pin[1]],
      hw: tw / 2 + 3,
      hh: HOME_LABEL_SIZE / 2 + 3,
      angle: 0,
    })
  }

  // Street names, most useful first: the car's street, its corners, home's street, then avenues, then the rest.
  const byName = new Map<string, number[]>()
  for (const i of visible) {
    const name = ds.segments[i].name
    if (!name || /Bridge|Mall$/.test(name)) continue
    byName.set(name, [...(byName.get(name) ?? []), i])
  }
  const center: Pt = [w / 2, h / 2]
  const homeStreet = home ? nearestSegmentName(ds, home, visible) : null
  const first = [face.name, face.from, face.to, homeStreet].filter((n): n is string => !!n && byName.has(n))
  const carStreets = [face.name, face.from, face.to]
  const anchorOf = (name: string): Pt =>
    name === homeStreet && homeOut && !carStreets.includes(name) ? homeOut.at : car
  const rest = [...byName.keys()]
    .filter((n) => !first.includes(n))
    .map((n) => ({ n, d: Math.min(...byName.get(n)!.map((i) => segDist(ds, i, proj, center))) }))
    .sort((a, b) => Number(isMajor(b.n)) - Number(isMajor(a.n)) || a.d - b.d)
    .map((r) => r.n)

  const labels: SpotLabel[] = []
  for (const name of [...new Set(first), ...rest]) {
    const anchor = first.includes(name) ? anchorOf(name) : center
    const text = shortStreet(name)
    const major = isMajor(name)
    const tw = textWidth(text, LABEL_SIZE)
    // Each straight run of the street gets a chance, nearest the anchor first.
    const runs = chains(ds, byName.get(name)!).map((run) => {
      const pts = run.flatMap((i) => ds.segments[i].nodes.map((n) => proj(ds.nodes[n])))
      const [a, b] = extent(pts)
      return { a, b }
    })
    let placed: SpotLabel | null = null
    for (const { a, b } of runs.sort((r, s) => lineDist(anchor, r.a, r.b) - lineDist(anchor, s.a, s.b))) {
      const c = clip(a, b, 4, 4, w - 4, h - 4)
      if (!c) continue
      const L = dist(c[0], c[1])
      if (L < tw + 10) continue
      const ux = (c[1][0] - c[0][0]) / L
      const uy = (c[1][1] - c[0][1]) / L
      const angle = upright((Math.atan2(uy, ux) * 180) / Math.PI)
      const at0 = (anchor[0] - c[0][0]) * ux + (anchor[1] - c[0][1]) * uy
      const lo = tw / 2 + 5
      const hi = L - tw / 2 - 5
      const tries: number[] = []
      for (let s = lo; s <= hi; s += 8) tries.push(s)
      tries.sort((p, q) => Math.abs(p - at0) - Math.abs(q - at0))
      for (const s of tries) {
        const pos: Pt = [c[0][0] + ux * s, c[0][1] + uy * s]
        const box: Box = { c: pos, hw: tw / 2 + 3, hh: LABEL_SIZE / 2 + 2, angle }
        if (taken.some((t) => overlaps(t, box))) continue
        taken.push(box)
        placed = { x: pos[0], y: pos[1], angle, text, major }
        break
      }
      if (placed) break
    }
    if (placed) labels.push(placed)
  }

  return {
    streets,
    curb,
    car,
    home: homeOut,
    homeLabel,
    labels,
    streetWidth: Math.max(4, Math.min(9, (9 * MIN_M) / m)),
  }
}

/** Whether a polyline passes through the frame even with every point outside it. */
function crosses(pts: Pt[], w: number, h: number) {
  for (let i = 1; i < pts.length; i++) if (clip(pts[i - 1], pts[i], 0, 0, w, h)) return true
  return false
}

function segDist(ds: Dataset, i: number, proj: (p: LngLat) => Pt, p: Pt) {
  const pts = ds.segments[i].nodes.map((n) => proj(ds.nodes[n]))
  return lineDist(p, pts[0], pts.at(-1)!)
}

/** Distance from p to the segment a–b. */
function lineDist(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
  return dist(p, [a[0] + t * dx, a[1] + t * dy])
}

/** The two points farthest apart along the run's own direction. */
function extent(pts: Pt[]): [Pt, Pt] {
  const d: Pt = [pts.at(-1)![0] - pts[0][0], pts.at(-1)![1] - pts[0][1]]
  const along = (p: Pt) => p[0] * d[0] + p[1] * d[1]
  let lo = pts[0]
  let hi = pts[0]
  for (const p of pts) {
    if (along(p) < along(lo)) lo = p
    if (along(p) > along(hi)) hi = p
  }
  return [lo, hi]
}

/** Groups a street's segments into straight runs joined end to end. */
function chains(ds: Dataset, segs: number[]): number[][] {
  const dir = (i: number) => {
    const n = ds.segments[i].nodes
    const a = ds.nodes[n[0]]
    const b = ds.nodes[n.at(-1)!]
    return Math.atan2((b[1] - a[1]) * M_PER_LAT, (b[0] - a[0]) * M_PER_LNG)
  }
  const ends = new Map<number, number[]>()
  for (const i of segs) {
    const n = ds.segments[i].nodes
    for (const e of [n[0], n.at(-1)!]) ends.set(e, [...(ends.get(e) ?? []), i])
  }
  const straight = (i: number, j: number) => {
    const diff = Math.abs(dir(i) - dir(j)) % Math.PI
    return Math.min(diff, Math.PI - diff) < (20 * Math.PI) / 180
  }
  const seen = new Set<number>()
  const out: number[][] = []
  for (const start of segs) {
    if (seen.has(start)) continue
    seen.add(start)
    const run = [start]
    for (let q = 0; q < run.length; q++) {
      const n = ds.segments[run[q]].nodes
      for (const e of [n[0], n.at(-1)!])
        for (const j of ends.get(e) ?? [])
          if (!seen.has(j) && straight(start, j)) {
            seen.add(j)
            run.push(j)
          }
    }
    out.push(run)
  }
  return out
}

function nearestSegmentName(ds: Dataset, p: LngLat, among: number[]): string | null {
  let best: string | null = null
  let bestD = Infinity
  const proj = ([lng, lat]: LngLat): Pt => [lng * M_PER_LNG, lat * M_PER_LAT]
  const q = proj(p)
  for (const i of among) {
    const sg = ds.segments[i]
    if (!sg.name || sg.oneway === null) continue
    const pts = sg.nodes.map((n) => proj(ds.nodes[n]))
    for (let k = 1; k < pts.length; k++) {
      const d = lineDist(q, pts[k - 1], pts[k])
      if (d < bestD) {
        bestD = d
        best = sg.name
      }
    }
  }
  return best
}
