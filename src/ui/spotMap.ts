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
  /** Where the home label goes: text-anchor start (right of the marker), end (left of it) or middle (above or below). */
  homeLabel: { at: Pt; anchor: 'start' | 'end' | 'middle' } | null
  labels: SpotLabel[]
  streetWidth: number
}

/** Meters per pixel at the closest: about three Park Slope blocks across a phone-wide card. */
const MIN_M = 1.2
/** Closest zoom of all, for a very short block. */
const CLOSEST_M = 0.3
/** Past this, side-street names no longer fit, so a far home is pinned to the edge instead of fitted. */
const MAX_M = 6
/** Pixels the car's block should span when the map is on the car alone, so its side shows past the marker. */
const SIDE_PX = 90
/**
 * Fewest pixels between the car and home markers' centers, so their circles never touch. A home on the car's own block
 * is drawn this far off in its true direction rather than zoomed in on, which would lose the cross streets.
 */
const MIN_APART = 30
/** Room kept around the car and home: wider at the sides for the home label. */
const PAD_X = 48
const PAD_Y = 22
/** Home this close to the edge still counts as on the map. */
const INSIDE = 14
/** Inset of a home pinned to the edge, leaving room for its pointer. */
const EDGE = 28
const M_PER_LNG = 84_300
const M_PER_LAT = 110_540

export const LABEL_SIZE = 12 // --text-xs, the smallest text Dodger draws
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
  // On the car alone, a short block is zoomed in so its colored side shows past the car marker.
  const carM = Math.max(CLOSEST_M, Math.min(MIN_M, ds.segments[face.segment].lengthM / SIDE_PX))
  let m = carM
  let mid: LngLat = at
  if (home) {
    const dx = Math.abs(home[0] - at[0]) * M_PER_LNG
    const dy = Math.abs(home[1] - at[1]) * M_PER_LAT
    const need = Math.max(dx / Math.max(1, w - 2 * PAD_X), dy / Math.max(1, h - 2 * PAD_Y))
    if (need <= MAX_M) {
      m = Math.max(carM, need)
      mid = [(home[0] + at[0]) / 2, (home[1] + at[1]) / 2]
    } else m = carM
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
    // A home on the car's own block is drawn just clear of the car, in its true direction.
    const gap = dist(pin, car)
    if (gap < MIN_APART) {
      const [ux, uy] = gap > 0.5 ? [(pin[0] - car[0]) / gap, (pin[1] - car[1]) / gap] : [0, -1]
      pin = [car[0] + ux * MIN_APART, car[1] + uy * MIN_APART]
    }
    homeOut = { at: pin, edge }
    taken.push({ c: pin, hw: 15, hh: 15, angle: 0 })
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
  const fits = (box: Box) => {
    const [x0, y0, x1, y1] = bounds(box)
    return x0 >= 2 && y0 >= 2 && x1 <= w - 2 && y1 <= h - 2 && !taken.some((t) => overlaps(t, box))
  }
  /** A street's name along the street, or offset beside it, nearest the anchor; null if it can't fit. */
  const alongStreet = (name: string, anchor: Pt, offsets: number[]): SpotLabel | null => {
    const text = shortStreet(name)
    const major = isMajor(name)
    const tw = textWidth(text, LABEL_SIZE)
    // Each straight run of the street gets a chance, nearest the anchor first.
    const runs = chains(ds, byName.get(name)!).map((run) => {
      const pts = run.flatMap((i) => ds.segments[i].nodes.map((n) => proj(ds.nodes[n])))
      return extent(pts)
    })
    runs.sort((r, q) => lineDist(anchor, r[0], r[1]) - lineDist(anchor, q[0], q[1]))
    for (const off of offsets)
      for (const [a, b] of runs) {
        const c = clip(a, b, 4, 4, w - 4, h - 4)
        if (!c) continue
        const L = dist(c[0], c[1])
        if (L < tw + 10) continue
        const ux = (c[1][0] - c[0][0]) / L
        const uy = (c[1][1] - c[0][1]) / L
        const angle = upright((Math.atan2(uy, ux) * 180) / Math.PI)
        const at0 = (anchor[0] - c[0][0]) * ux + (anchor[1] - c[0][1]) * uy
        const tries: number[] = []
        for (let t = tw / 2 + 5; t <= L - tw / 2 - 5; t += 6) tries.push(t)
        tries.sort((p, q) => Math.abs(p - at0) - Math.abs(q - at0))
        for (const t of tries) {
          const pos: Pt = [c[0][0] + ux * t - uy * off, c[0][1] + uy * t + ux * off]
          const box: Box = { c: pos, hw: tw / 2 + 3, hh: LABEL_SIZE / 2 + 2, angle }
          if (!fits(box)) continue
          taken.push(box)
          return { x: pos[0], y: pos[1], angle, text, major }
        }
      }
    return null
  }
  // The car's own street is always named: on the street, then beside it, then level next to the car.
  if (byName.has(face.name)) {
    const label =
      alongStreet(face.name, car, [0, 13, -13]) ??
      (() => {
        const text = shortStreet(face.name)
        const tw = textWidth(text, LABEL_SIZE)
        const spots = around(car, 18, tw, LABEL_SIZE + 4)
        const pick = spots.find((p) => fits(p.box)) ?? leastCrowded(spots, taken, w, h)
        taken.push(pick.box)
        return { x: pick.box.c[0], y: pick.box.c[1], angle: 0, text, major: isMajor(face.name) }
      })()
    labels.push(label)
  }

  // Home's label goes on whichever side of its marker is clear of the car and the car's street name.
  if (homeOut) {
    const tw = textWidth(homeText, HOME_LABEL_SIZE)
    const spots = around(homeOut.at, 17, tw, HOME_LABEL_SIZE + 6)
    const pick = spots.find((p) => fits(p.box)) ?? leastCrowded(spots, taken, w, h)
    taken.push(pick.box)
    homeLabel = { at: pick.text, anchor: pick.anchor }
  }

  for (const name of [...new Set(first), ...rest]) {
    if (name === face.name) continue
    const label = alongStreet(name, first.includes(name) ? anchorOf(name) : center, [0])
    if (label) labels.push(label)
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

/** Axis-aligned bounds of a turned box: [x0, y0, x1, y1]. */
function bounds(b: Box): [number, number, number, number] {
  const c = corners(b)
  const xs = c.map((p) => p[0])
  const ys = c.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

type Spot = { box: Box; text: Pt; anchor: 'start' | 'end' | 'middle' }

/** Places for level text of width tw next to a marker at `at`: right, left, above, below, then the four corners. */
function around(at: Pt, gap: number, tw: number, th: number): Spot[] {
  const [x, y] = at
  const hh = th / 2
  const spot = (dx: number, dy: number, anchor: Spot['anchor']): Spot => {
    const tx = x + dx
    const ty = y + dy
    const cx = anchor === 'start' ? tx + tw / 2 : anchor === 'end' ? tx - tw / 2 : tx
    return { box: { c: [cx, ty], hw: tw / 2 + 3, hh, angle: 0 }, text: [tx, ty], anchor }
  }
  const up = gap + hh - 2
  return [
    spot(gap, 0, 'start'),
    spot(-gap, 0, 'end'),
    spot(0, -up, 'middle'),
    spot(0, up, 'middle'),
    spot(gap - 6, -up, 'start'),
    spot(gap - 6, up, 'start'),
    spot(6 - gap, -up, 'end'),
    spot(6 - gap, up, 'end'),
  ]
}

/** When no side is clear: the one inside the frame that overlaps the fewest things. */
function leastCrowded(spots: Spot[], taken: Box[], w: number, h: number): Spot {
  const score = (s: Spot) => {
    const [x0, y0, x1, y1] = bounds(s.box)
    const out = Math.max(0, 2 - x0) + Math.max(0, 2 - y0) + Math.max(0, x1 - w + 2) + Math.max(0, y1 - h + 2)
    return taken.filter((t) => overlaps(t, s.box)).length * 1000 + out
  }
  return spots.reduce((best, s) => (score(s) < score(best) ? s : best))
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
