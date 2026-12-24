import { haversineMeters, type LngLat } from '../engine/geo.ts'
import type { Lap } from '../engine/lap.ts'
import type { Dataset } from '../engine/types.ts'
import { BRAND, CANVAS_FONT, SCORE_COLOR } from './colors.ts'

/**
 * The Victory Lap map, drawn as a pure function of time: `draw(g, t)` paints the frame `t` ms after the start, with
 * every moving part (car, trail, sparkles, "+1"s, confetti, rings) worked out from `t` rather than stepped frame by
 * frame. A dropped frame then can't make anything jump, and the same scene drives both the card in the app and the
 * exported video. Sounds come out as a list of timed events, played on the audio clock.
 */

export const YELLOW = BRAND.yellow
const CONFETTI = [YELLOW, '#ffffff', BRAND.legal, SCORE_COLOR[6], YELLOW]
export const FONT = CANVAS_FONT

/** After landing: the score starts counting after this many ms and takes this long. */
export const SCORE_DELAY = 250
export const SCORE_MS = 900

export type SoundEvent = { at: number; kind: 'blip' | 'block' | 'fanfare' | 'score'; v: number }

type Pt = [number, number]

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
/** Ease in and out (quadratic), its inverse, and its slope (0–2). */
export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const easeInv = (y: number) => (y < 0.5 ? Math.sqrt(y / 2) : 1 - Math.sqrt(2 * (1 - y)) / 2)
const slope = (t: number) => (t < 0.5 ? 4 * t : 4 * (1 - t))
export const easeOut = (t: number) => 1 - (1 - t) ** 3
const easeOutInv = (y: number) => 1 - Math.cbrt(1 - y)
/** Overshoots a little and settles, for the "P" landing. */
export const easeBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2

/** A small seeded random, so sparkles and confetti come out the same on every frame and in the video. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Distance covered by something launched at v px/s with drag k (1/s), after a seconds. */
const coast = (v: number, k: number, a: number) => (v * (1 - Math.exp(-k * a))) / k

/** Screen geometry for the lap: its line in pixels with distances along it, and a projector for anything else. */
export function layout(lap: Lap, w: number, h: number, pad: number, canonical = false) {
  const lat0 = lap.line.reduce((s, p) => s + p[1], 0) / lap.line.length
  const kx = Math.cos((lat0 * Math.PI) / 180)
  // Canonical: turned so the longest leg runs straight up the screen, which hides which way the streets really run.
  let th = 0
  if (canonical) {
    let best = -1
    for (let i = 1; i < lap.line.length; i++) {
      const dx = (lap.line[i][0] - lap.line[i - 1][0]) * kx
      const dy = lap.line[i][1] - lap.line[i - 1][1]
      const len = Math.hypot(dx, dy)
      if (len > best) {
        best = len
        th = Math.PI / 2 - Math.atan2(dy, dx)
      }
    }
  }
  const [cos, sin] = [Math.cos(th), Math.sin(th)]
  const rx = (p: LngLat) => p[0] * kx * cos - p[1] * sin
  const ry = (p: LngLat) => p[0] * kx * sin + p[1] * cos
  const xs = lap.line.map(rx)
  const ys = lap.line.map(ry)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  // Fit, with a floor so a one-block search isn't blown up to fill the card.
  const span = Math.max(x1 - x0, y1 - y0, 0.0035)
  const s = Math.min((w - pad * 2) / Math.max(x1 - x0, span * 0.5), (h - pad * 2) / Math.max(y1 - y0, span * 0.5))
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const project = (p: LngLat): Pt => [w / 2 + (rx(p) - cx) * s, h / 2 - (ry(p) - cy) * s]
  const pts = lap.line.map(project)
  const along = [0]
  for (let i = 1; i < lap.line.length; i++) along.push(along[i - 1] + haversineMeters(lap.line[i - 1], lap.line[i]))
  const total = along[along.length - 1] || 1
  let px = 0
  for (let i = 1; i < pts.length; i++) px += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  /** Index of the vertex that ends the piece of line at m meters. */
  const seg = (m: number) => {
    let lo = 1
    let hi = along.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (along[mid] < m) lo = mid + 1
      else hi = mid
    }
    return Math.max(1, lo)
  }
  const at = (m: number): { p: Pt; dir: Pt; i: number } => {
    const i = seg(Math.min(total, Math.max(0, m)))
    const a = pts[i - 1] ?? pts[0]
    const b = pts[i] ?? pts[0]
    const d = along[i] - along[i - 1]
    const k = d > 0 ? clamp01((m - along[i - 1]) / d) : 0
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return {
      p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k],
      dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
      i,
    }
  }
  return { project, pts, along, at, total, pxPerM: px / total }
}

/** Drivable streets that fall in a w×h box, as pixel polylines. */
function nearbyStreets(ds: Dataset, project: (p: LngLat) => Pt, w: number, h: number): Pt[][] {
  const out: Pt[][] = []
  for (const sg of ds.segments) {
    if (!sg || sg.oneway === null) continue
    const pts = sg.nodes.map((i) => project(ds.nodes[i] as LngLat))
    if (pts.some(([x, y]) => x > -60 && x < w + 60 && y > -60 && y < h + 60)) out.push(pts)
  }
  return out
}

/** Small round dots every `gap` px along a polyline: the faint trail of the drive still to come. */
function dotTrail(g: CanvasRenderingContext2D, pts: Pt[], upTo: number, gap: number, r: number) {
  let left = 0
  let walked = 0
  g.beginPath()
  for (let i = 1; i < pts.length && walked < upTo; i++) {
    const [ax, ay] = pts[i - 1]
    const [bx, by] = pts[i]
    const len = Math.hypot(bx - ax, by - ay)
    let d = left
    while (d <= len && walked + d <= upTo) {
      const k = len ? d / len : 0
      const x = ax + (bx - ax) * k
      const y = ay + (by - ay) * k
      g.moveTo(x + r, y)
      g.arc(x, y, r, 0, Math.PI * 2)
      d += gap
    }
    left = d - len
    walked += len
  }
  g.fill()
}

export type SceneOptions = {
  /** The beat before the car sets off, ms. */
  delay: number
  reduce?: boolean
  /** Private: no real streets, and the route turned to a standard orientation on a dot grid. For sharing. */
  private?: boolean
}

/** Build the scene for a W×H map, with the finished lap framed in its top `frameH` px (the results cover the rest). */
export function lapScene(lap: Lap, ds: Dataset | null, W: number, H: number, frameH: number, opts: SceneOptions) {
  const { delay, reduce = false } = opts
  const priv = !!opts.private
  const L = layout(lap, W, frameH, 30, priv)
  const streets = ds && !priv ? nearbyStreets(ds, L.project, W, H) : []
  const driveMs = reduce ? 0 : Math.min(8000, Math.max(5000, 3500 + L.total * 2.5))
  const landAt = delay + driveMs
  /** When the last of the confetti has gone and the score has finished counting. */
  const doneAt = landAt + 2200
  const end = L.at(L.total).p
  const uAt = (t: number) => (driveMs ? clamp01((t - delay) / driveMs) : t >= delay ? 1 : 0)
  const timeOf = (frac: number) => delay + driveMs * easeInv(clamp01(frac))

  // Beats along the drive: about one per 45 m, 8 to 28 in all, and never closer than 22 px in the finished framing.
  // Each one blips and throws off sparkles as the car passes it.
  const count = Math.min(28, Math.max(8, Math.round(L.total / 45)))
  const step = Math.max(L.total / (count + 1), 22 / L.pxPerM)
  const dots: { m: number; at: number; p: Pt; sparks: Pt[] }[] = []
  const rand = rng(lap.line.length * 7919 + Math.round(L.total))
  for (let m = step; m < L.total - step * 0.5; m += step) {
    const { p } = L.at(m)
    const sparks: Pt[] = [0, 1, 2].map(() => {
      const a = rand() * Math.PI * 2
      return [Math.cos(a) * 84, Math.sin(a) * 84 - 24]
    })
    dots.push({ m, at: timeOf(m / L.total), p, sparks })
  }
  // Each block ticks over when the car is halfway into it, with a "+1" where the car is.
  const blockTimes: number[] = []
  for (let i = 1; i <= lap.blocks; i++) blockTimes.push(timeOf((i - 0.5) / lap.blocks))
  const blockPops = blockTimes.map((at) => ({ at, p: L.at(ease(uAt(at)) * L.total).p }))
  const confetti = Array.from({ length: 70 }, (_, i) => {
    const a = -Math.PI / 2 + (rand() - 0.5) * Math.PI * 1.6
    const v = 180 + rand() * 300
    return {
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      a0: rand() * 6,
      va: (rand() - 0.5) * 24,
      w: 3 + rand() * 4,
      c: CONFETTI[i % 5],
    }
  })

  const events: SoundEvent[] = [
    ...(driveMs ? dots.map((d) => ({ at: d.at, kind: 'blip' as const, v: d.m / L.total })) : []),
    ...blockTimes.filter((t) => t < landAt).map((at) => ({ at, kind: 'block' as const, v: 0 })),
    { at: landAt, kind: 'fanfare', v: 0 },
  ]

  // Before the car sets off, the route traces itself on as a faint dotted trail, start to spot.
  const traceMs = Math.min(delay * 0.85, 650)
  let linePx = 0
  for (let i = 1; i < L.pts.length; i++)
    linePx += Math.hypot(L.pts[i][0] - L.pts[i - 1][0], L.pts[i][1] - L.pts[i - 1][1])
  const start = L.pts[0]

  /** Heading averaged over a short stretch of road, so the car turns corners instead of snapping round them. */
  const headingAt = (m: number): Pt => {
    const r = 9 / L.pxPerM
    let x = 0
    let y = 0
    for (let k = -2; k <= 2; k++) {
      const d = L.at(m + (k * r) / 2).dir
      const w = 3 - Math.abs(k)
      x += d[0] * w
      y += d[1] * w
    }
    const len = Math.hypot(x, y) || 1
    return [x / len, y / len]
  }

  const blocksAt = (t: number) => blockTimes.filter((b) => b <= t).length

  function draw(g: CanvasRenderingContext2D, t: number) {
    const u = uAt(t)
    const m = ease(u) * L.total
    const head = L.at(m)
    const since = t < landAt ? -1 : (t - landAt) / 1000
    // The camera starts close on the car and pulls back to the whole lap by the time it parks.
    const k = easeOut(u)
    const z = 1.7 - 0.7 * k
    const fx = head.p[0] + (W / 2 - head.p[0]) * k
    const fy = head.p[1] + (H / 2 - head.p[1]) * k
    const shake = since < 0 ? 0 : Math.max(0, 1 - since / 0.32)
    g.save()
    g.translate(W / 2, H / 2)
    g.scale(z, z)
    g.translate(-fx + Math.sin(t / 18) * 3 * shake, -fy + Math.cos(t / 23) * 3 * shake)
    g.lineCap = 'round'
    g.lineJoin = 'round'
    if (priv) {
      // A plain dot grid, so the lap reads as a map without being one.
      g.fillStyle = '#ffffff24'
      const gap = 22
      for (let x = -W; x < W * 2; x += gap) for (let y = -H; y < H * 2; y += gap) g.fillRect(x - 1, y - 1, 2, 2)
    } else {
      // The neighborhood, faint, in one stroke.
      g.strokeStyle = '#ffffff1f'
      g.lineWidth = 2 / z
      g.beginPath()
      for (const s of streets) s.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
      g.stroke()
    }
    // The route ahead: a faint dotted trail, traced on from the start before the car sets off. The car's solid line
    // covers the dots as it goes, so the trail is eaten behind it.
    const traced = traceMs > 0 ? easeOut(clamp01(t / traceMs)) * linePx : linePx
    if (u < 1 && traced > 0) {
      g.fillStyle = '#ffffff5c'
      dotTrail(g, L.pts, traced, 7 / z, 1.25 / z)
      // Where the drive began: a small hollow ring.
      g.strokeStyle = '#ffffff5c'
      g.lineWidth = 1.5 / z
      g.beginPath()
      g.arc(start[0], start[1], 4.5, 0, Math.PI * 2)
      g.stroke()
    }
    // Driven so far: a soft wide glow under a solid line (cheaper and steadier than a canvas shadow).
    if (m > 0) {
      g.beginPath()
      g.moveTo(L.pts[0][0], L.pts[0][1])
      for (let i = 1; i < head.i; i++) g.lineTo(L.pts[i][0], L.pts[i][1])
      g.lineTo(head.p[0], head.p[1])
      g.strokeStyle = '#ffd60a2e'
      g.lineWidth = 11
      g.stroke()
      g.strokeStyle = '#ffd60ad0'
      g.lineWidth = 4
      g.stroke()
    }
    // Each beat the car passes: a quick white ring off the line and three sparkles.
    let lastEat = -1e9
    for (const d of dots) {
      if (d.at > t || !driveMs) continue
      lastEat = Math.max(lastEat, d.at)
      const age = (t - d.at) / 300
      if (age <= 1) {
        g.globalAlpha = 0.85 * (1 - age)
        g.strokeStyle = '#fff'
        g.lineWidth = 1.5
        g.beginPath()
        g.arc(d.p[0], d.p[1], 4 + easeOut(age) * 9, 0, Math.PI * 2)
        g.stroke()
      }
      const sa = (t - d.at) / 420
      if (sa <= 1 && t < landAt + 200) {
        const a = (t - d.at) / 1000
        g.globalAlpha = 1 - sa
        g.fillStyle = sa < 0.3 ? '#fff' : YELLOW
        for (const v of d.sparks) {
          g.beginPath()
          g.arc(d.p[0] + coast(v[0], 5, a), d.p[1] + coast(v[1], 5, a), 1.3 * (1 - sa) + 0.4, 0, Math.PI * 2)
          g.fill()
        }
      }
    }
    g.globalAlpha = 1
    // "+1" for each block, rising off the car.
    g.font = `800 ${Math.round(13 / z)}px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = YELLOW
    for (const pp of blockPops) {
      const age = (t - pp.at) / 900
      if (age < 0 || age > 1 || pp.at >= landAt) continue
      g.globalAlpha = age < 0.15 ? age / 0.15 : 1 - (age - 0.15) / 0.85
      g.fillText('+1', pp.p[0] + 14 / z, pp.p[1] - (16 + easeOut(age) * 22) / z)
    }
    g.globalAlpha = 1
    // The spot: a ring that breathes while the car is on its way, then two shock waves when it lands.
    g.strokeStyle = YELLOW
    g.lineWidth = 2
    if (since < 0) {
      g.globalAlpha = 0.4 + 0.3 * Math.sin(t / 160)
      g.beginPath()
      g.arc(end[0], end[1], 12 + 2 * Math.sin(t / 160), 0, Math.PI * 2)
      g.stroke()
    }
    for (const lag of [0, 0.18]) {
      const r = since - lag
      if (since < 0 || r < 0 || r > 0.9) continue
      g.globalAlpha = 1 - r / 0.9
      g.beginPath()
      g.arc(end[0], end[1], 14 + easeOut(r / 0.9) * 70, 0, Math.PI * 2)
      g.stroke()
    }
    g.globalAlpha = 1
    // The car: a yellow puck, stretched with speed, swelling a touch at each beat, landing as a bouncing "P".
    const carP = since >= 0 ? end : head.p
    const gulp = since < 0 ? Math.max(0, 1 - (t - lastEat) / 160) : 0
    const land = since < 0 ? 1 : easeBack(Math.min(1, since / 0.45))
    const r = since < 0 ? 9 + 1.2 * gulp : 11 * (0.4 + 0.6 * land)
    const speed = since < 0 && driveMs ? slope(u) / 2 : 0
    const dir = headingAt(m)
    g.save()
    g.translate(carP[0], carP[1])
    g.rotate(Math.atan2(dir[1], dir[0]))
    g.fillStyle = '#ffd60a33'
    g.beginPath()
    g.ellipse(0, 0, r * 1.9 * (1 + 0.2 * speed), r * 1.9, 0, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = YELLOW
    g.beginPath()
    g.ellipse(0, 0, r * (1 + 0.22 * speed), r * (1 - 0.1 * speed), 0, 0, Math.PI * 2)
    g.fill()
    if (since < 0) {
      g.fillStyle = '#000'
      g.beginPath()
      g.moveTo(5.5, 0)
      g.lineTo(-4, 4.5)
      g.lineTo(-1.8, 0)
      g.lineTo(-4, -4.5)
      g.closePath()
      g.fill()
    }
    g.restore()
    if (since >= 0) {
      g.fillStyle = '#000'
      g.font = `800 ${Math.round(r * 1.3)}px ${FONT}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('P', carP[0], carP[1] + 0.5)
    }
    // Confetti: tumbling strips with drag and gravity.
    if (since >= 0 && since < 2) {
      const kd = 1.83
      const G = 576
      g.globalAlpha = 1 - since / 2
      for (const p of confetti) {
        const x = end[0] + coast(p.vx, kd, since)
        const y = end[1] + coast(p.vy - G / kd, kd, since) + (G / kd) * since
        const a = p.a0 + p.va * since
        g.save()
        g.translate(x, y)
        g.rotate(a)
        g.fillStyle = p.c
        g.fillRect(-p.w / 2, -1.5, p.w, 3 + Math.abs(Math.sin(a * 2)) * 2)
        g.restore()
      }
      g.globalAlpha = 1
    }
    g.restore()
  }

  return { draw, events, blocksAt, blockTimes, delay, driveMs, landAt, doneAt }
}

/** The score shown `t` ms after landing, counting up to `target` (0–100). */
export const scoreAt = (target: number, sinceLand: number) =>
  target * easeOut(clamp01((sinceLand - SCORE_DELAY) / SCORE_MS))

/** Soft ticks each time the counting score passes a multiple of 5, as times after landing. */
export function scoreEvents(target: number): number[] {
  const out: number[] = []
  for (let c = 5; c < target; c += 5) out.push(SCORE_DELAY + SCORE_MS * easeOutInv(c / target))
  return out
}

/** The card's headline: how it went, in two words. No exclamation points (voice rules). */
export function headline(score: number | undefined, searchMinutes: number | undefined) {
  const s = score ?? 0
  if (searchMinutes != null && searchMinutes <= 3) return 'Quick find'
  if (s >= 90) return 'Top spot'
  if (s >= 80) return 'Strong spot'
  if (s >= 60) return 'Solid spot'
  return 'You’re parked'
}
