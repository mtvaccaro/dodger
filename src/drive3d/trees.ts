import * as THREE from 'three'

/**
 * Street trees by species: crown shape, bark, and what the leaves are doing on a given day. Timings are day-of-year
 * for New York in a normal year (leaf-out starts, fall color starts, bare by), nudged by recent temperatures.
 */
export type Form = 'round' | 'vase' | 'oval' | 'column' | 'cone'

type Profile = {
  form: Form
  leaf: string
  fall: string
  out: number
  color: number
  drop: number
  bark: string
  size?: number
  /** Holds dry brown leaves through winter (pin oaks do). */
  holds?: string
  /** Flowers before the leaves: color and day-of-year window. */
  bloom?: [string, number, number]
}

const P = (
  form: Form,
  leaf: string,
  fall: string,
  out: number,
  color: number,
  drop: number,
  extra: Partial<Profile> = {},
): Profile => ({
  form,
  leaf,
  fall,
  out,
  color,
  drop,
  bark: '#3a332d',
  ...extra,
})

const LINDEN = P('oval', '#3a522e', '#b59a32', 108, 288, 312)
const OAK = P('round', '#35492b', '#8e4426', 115, 292, 322)
const ELM = P('vase', '#3e522d', '#a89040', 110, 290, 315)
const ASH = P('oval', '#3d532d', '#b59a3a', 120, 275, 298)
const CHERRY = P('round', '#3a4f2c', '#b0552a', 102, 280, 305, { size: 0.75, bloom: ['#ecc6cf', 95, 110] })

/** The census's species names. Anything not listed gets DEFAULT. */
const SPECIES: Record<string, Profile> = {
  'London planetree': P('round', '#3d4f2e', '#9a7a3a', 112, 300, 332, { bark: '#9a9282', size: 1.15 }),
  'pin oak': P('cone', '#34482c', '#8a3b22', 114, 290, 318, { holds: '#6e4a2e' }),
  honeylocust: P('vase', '#5b6e2e', '#c9a22a', 125, 276, 300),
  'littleleaf linden': LINDEN,
  'American linden': LINDEN,
  'silver linden': LINDEN,
  'Crimean linden': LINDEN,
  'Callery pear': P('oval', '#36502c', '#7d2a2a', 104, 300, 332, { bloom: ['#f1efe8', 90, 106] }),
  ginkgo: P('column', '#4d6a2c', '#e0b52a', 112, 300, 322, { bark: '#4a423a' }),
  'Norway maple': P('round', '#33482a', '#c9a030', 105, 295, 318),
  'crimson king maple': P('round', '#4a2a2e', '#6a2a20', 105, 295, 318),
  Sophora: P('round', '#41562f', '#a8973c', 125, 295, 315),
  'Japanese zelkova': P('vase', '#3c552e', '#a8582a', 108, 293, 318),
  'green ash': ASH,
  'white ash': ASH,
  cherry: CHERRY,
  'Kwanzan cherry': CHERRY,
  "'Schubert' chokecherry": P('round', '#4a2f35', '#7a3a2a', 102, 285, 308, {
    size: 0.75,
    bloom: ['#f1efe8', 100, 112],
  }),
  'swamp white oak': OAK,
  'northern red oak': { ...OAK, fall: '#9a3322' },
  "Schumard's oak": { ...OAK, fall: '#a0301f' },
  'willow oak': P('oval', '#3b502c', '#9a7a3a', 115, 295, 325),
  'red maple': P('oval', '#3c502c', '#b8382a', 100, 278, 305),
  'sugar maple': P('round', '#36502c', '#d07a2a', 108, 280, 305),
  'Chinese elm': ELM,
  'American elm': ELM,
  'common hackberry': ELM,
  sweetgum: P('cone', '#34492b', '#7a2a3a', 110, 290, 322),
}
const DEFAULT = P('round', '#38502d', '#a8803a', 110, 288, 312)
export const profileOf = (name: string) => SPECIES[name] ?? DEFAULT

/** NYC normal daily mean temperature, °F, mid-month. */
const NORMAL_F = [33, 35, 42, 53, 63, 72, 78, 76, 69, 58, 48, 38]
const normalAt = (doy: number) => {
  const m = ((doy - 15) / 30.44 + 12) % 12
  const i = Math.floor(m)
  return NORMAL_F[i] + (NORMAL_F[(i + 1) % 12] - NORMAL_F[i]) * (m - i)
}

const DOY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
})
export function dayOfYear(at: Date) {
  const [m, d, y] = DOY.format(at).split('/').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5) + 1
}

/**
 * Where the season is for trees: a warm stretch pulls spring forward and holds fall back, a cold one the reverse,
 * about a day and a half per degree off normal over the last two weeks, at most 12 days.
 */
export type Season = { spring: number; fall: number }
export function season(at: Date, mean14F: number | null): Season {
  const doy = dayOfYear(at)
  const s = mean14F === null ? 0 : Math.max(-12, Math.min(12, 1.5 * (mean14F - normalAt(doy - 7))))
  return { spring: doy + s, fall: doy - s }
}

/** `?season=` for demos: spring (pears in bloom), summer, fall (peak color), winter, or a date like 2026-10-28. */
export function seasonDate(param: string | null): Date | null {
  const fixed: Record<string, string> = { spring: '04-06', summer: '07-15', fall: '10-30', winter: '01-15' }
  if (!param) return null
  const md = fixed[param]
  const iso = md ? `2026-${md}` : param
  const d = new Date(`${iso}T12:00:00-05:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

const ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)))

/** How full the crown is (0 bare to 1) and its color. */
export function leafState(p: Profile, s: Season): { density: number; color: THREE.Color } {
  const c = new THREE.Color(p.leaf)
  if (s.spring < 200) {
    // Late winter into spring.
    if (p.bloom && s.spring >= p.bloom[1] && s.spring <= p.bloom[2])
      return { density: 0.85, color: new THREE.Color(p.bloom[0]) }
    const d = ramp(s.spring, p.out, p.out + 21)
    if (d === 0) return p.holds ? { density: 0.45, color: new THREE.Color(p.holds) } : { density: 0, color: c }
    // New leaves come out a fresh yellow-green and darken over a few weeks.
    c.lerp(new THREE.Color('#7f9c45'), 1 - ramp(s.spring, p.out + 10, p.out + 35))
    return { density: Math.max(d, p.holds ? 0.45 : 0), color: c }
  }
  // Summer into fall.
  const mid = p.color + (p.drop - p.color) * 0.5
  c.lerp(new THREE.Color(p.fall), ramp(s.fall, p.color - 4, mid))
  let d = 1 - ramp(s.fall, mid, p.drop)
  if (p.holds && d < 0.45) {
    d = 0.45
    c.set(p.holds)
  }
  return { density: d, color: c }
}

// ---- Tree cards: each tree is two crossed upright cards carrying a drawn tree, the way games draw foliage.

const FORMS: Form[] = ['round', 'vase', 'oval', 'column', 'cone']
/** Two drawings per form, so a block of the same species doesn't repeat. */
const VARIANTS = 2
const CELL_W = 192
const CELL_H = 384
/** Leaf layers: full and sparse, picked by how full the crown is. */
const LEAF_ROWS = 2

type Tip = { x: number; y: number; depth: number }

/** Grow one tree's branches, scaled to fit its cell, returning the twig tips (for the leaf layer to cluster around). */
function drawBranches(g: CanvasRenderingContext2D, ox: number, form: Form, seed: number): Tip[] {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  // Grow in free space first, then fit the whole tree into the cell, so crowns are never cut flat at the top.
  const segs: { x: number; y: number; x2: number; y2: number; w: number; bend: number }[] = []
  const tips: Tip[] = []
  const spec = {
    round: { trunk: 0.3, first: 0.17, spread: 0.6, ratio: 0.75, up: 0.12, depth: 6 },
    vase: { trunk: 0.24, first: 0.2, spread: 0.42, ratio: 0.78, up: 0.06, depth: 6 },
    oval: { trunk: 0.27, first: 0.17, spread: 0.36, ratio: 0.77, up: 0.22, depth: 6 },
    column: { trunk: 0.24, first: 0.19, spread: 0.2, ratio: 0.8, up: 0.38, depth: 6 },
    cone: { trunk: 0.16, first: 0.12, spread: 0.45, ratio: 0.7, up: -0.05, depth: 4 },
  }[form]
  const seg = (x: number, y: number, x2: number, y2: number, w: number) =>
    segs.push({ x, y, x2, y2, w, bend: rnd() - 0.5 })
  const grow = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const x2 = x + Math.sin(a) * len
    const y2 = y - Math.cos(a) * len
    seg(x, y, x2, y2, w)
    tips.push({ x: x2, y: y2, depth })
    if (depth === 0) return
    const kids = rnd() < 0.2 ? 3 : 2
    for (let k = 0; k < kids; k++) {
      let na = a + spec.spread * (k - (kids - 1) / 2) * 1.15 + (rnd() - 0.5) * 0.35
      na -= na * spec.up
      grow(x2, y2, na, len * (spec.ratio + (rnd() - 0.5) * 0.12), Math.max(0.8, w * 0.66), depth - 1)
    }
  }
  const top = CELL_H * (1 - spec.trunk)
  seg(0, CELL_H, (rnd() - 0.5) * 4, top, 11)
  if (form === 'cone') {
    // A central leader to the top, with laterals that droop a little and shorten toward the tip.
    const n = 9
    seg(0, top, 0, CELL_H * 0.06, 7)
    for (let i = 0; i < n; i++) {
      const y = top - (i / n) * (top - CELL_H * 0.1)
      const len = CELL_H * spec.first * (1 - (i / n) * 0.75)
      for (const side of [-1, 1]) grow(0, y, side * (1.2 + (rnd() - 0.5) * 0.3), len, 4.5 - i * 0.3, spec.depth)
    }
  } else {
    const limbs = 3
    for (let k = 0; k < limbs; k++) {
      const a = (k - (limbs - 1) / 2) * spec.spread * 0.9 + (rnd() - 0.5) * 0.2
      grow(0, top, a, CELL_H * spec.first * (0.9 + rnd() * 0.2), 8, spec.depth)
    }
  }
  // Fit: base stays at the bottom center; leave room at the top and sides for leaf clumps.
  const pad = 16
  const minY = Math.min(...segs.map((q) => Math.min(q.y, q.y2)))
  const halfW = Math.max(...segs.map((q) => Math.max(Math.abs(q.x), Math.abs(q.x2))))
  const k = Math.min(1, (CELL_H - pad) / (CELL_H - minY), (CELL_W / 2 - pad) / halfW)
  const X = (x: number) => ox + CELL_W / 2 + x * k
  const Yp = (y: number) => CELL_H - (CELL_H - y) * k
  for (const q of segs) {
    const w = Math.max(0.8, q.w * Math.sqrt(k))
    g.lineWidth = w
    g.beginPath()
    g.moveTo(X(q.x), Yp(q.y))
    g.quadraticCurveTo((X(q.x) + X(q.x2)) / 2 + q.bend * w * 2, (Yp(q.y) + Yp(q.y2)) / 2, X(q.x2), Yp(q.y2))
    g.stroke()
  }
  return tips.map((t) => ({ x: CELL_W / 2 + t.x * k, y: Yp(t.y), depth: t.depth }))
}

/** Clumps of leaves around the outer tips and along the small branches, in light grays the season's color tints. */
function drawLeaves(g: CanvasRenderingContext2D, ox: number, oy: number, tips: Tip[], share: number, seed: number) {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (const t of tips) {
    if (t.depth > 3 || rnd() > share) continue
    for (let i = 0; i < 4; i++) {
      const x = ox + t.x + (rnd() - 0.5) * 16
      const y = oy + t.y + (rnd() - 0.5) * 16
      const r = 3.5 + rnd() * 5
      const dark = 165 + rnd() * 25
      g.fillStyle = `rgb(${dark},${dark},${dark})`
      g.beginPath()
      g.arc(x, y + 1.5, r, 0, Math.PI * 2)
      g.fill()
      const v = 220 + rnd() * 35
      g.fillStyle = `rgb(${v},${v},${v})`
      g.beginPath()
      g.arc(x - 0.8, y - 0.8, r * 0.75, 0, Math.PI * 2)
      g.fill()
    }
  }
}

/**
 * Two atlases, one cell per form and variant: branches (white, tinted by the species' bark) and leaf layers (gray,
 * tinted by the season's leaf color) in two rows, full and sparse.
 */
export function treeAtlases() {
  const cols = FORMS.length * VARIANTS
  const bc = document.createElement('canvas')
  bc.width = cols * CELL_W
  bc.height = CELL_H
  const bg = bc.getContext('2d')!
  bg.strokeStyle = '#e6e6e6'
  bg.lineCap = 'round'
  const lc = document.createElement('canvas')
  lc.width = cols * CELL_W
  lc.height = CELL_H * LEAF_ROWS
  const lg = lc.getContext('2d')!
  FORMS.forEach((form, fi) => {
    for (let v = 0; v < VARIANTS; v++) {
      const col = fi * VARIANTS + v
      const seed = 101 + col * 7919
      const tips = drawBranches(bg, col * CELL_W, form, seed)
      drawLeaves(lg, col * CELL_W, 0, tips, 1, seed + 1)
      drawLeaves(lg, col * CELL_W, CELL_H, tips, 0.4, seed + 2)
    }
  })
  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }
  return { bark: tex(bc), leaves: tex(lc) }
}

/** Where a form's drawing sits in an atlas: [u0, v0, du, dv]. Leaf row 0 is full, 1 sparse. */
export function cellUV(form: Form, variant: number, row = 0, rows = 1): [number, number, number, number] {
  const cols = FORMS.length * VARIANTS
  const col = FORMS.indexOf(form) * VARIANTS + (variant % VARIANTS)
  return [col / cols, 1 - (row + 1) / rows, 1 / cols, 1 / rows]
}
export const LEAF_ATLAS_ROWS = LEAF_ROWS

/**
 * Two crossed cards, 1 wide and 1 tall, standing on the origin. Normals point up, so both cards light the same as
 * the ground under them instead of one going dark when it faces away from the sun.
 */
export function crossedCards(): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  for (const a of [0, Math.PI / 2]) {
    const c = Math.cos(a) * 0.5
    const s = Math.sin(a) * 0.5
    const quad = [
      [-c, 0, -s, 0, 0],
      [c, 0, s, 1, 0],
      [c, 1, s, 1, 1],
      [-c, 0, -s, 0, 0],
      [c, 1, s, 1, 1],
      [-c, 1, -s, 0, 1],
    ]
    for (const [x, y, z, u, v] of quad) {
      pos.push(x, y, z)
      uv.push(u, v)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  )
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return g
}

/** Accumulates copies of non-indexed geometries, each placed by a matrix, given one color, and mapped into an atlas cell. */
export class Batch {
  private pos: number[] = []
  private nor: number[] = []
  private col: number[] = []
  private uv: number[] = []
  private v = new THREE.Vector3()

  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, cell: [number, number, number, number]) {
    const p = g.attributes.position
    const t = g.attributes.uv
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m)
      this.pos.push(this.v.x, this.v.y, this.v.z)
      this.nor.push(0, 1, 0)
      this.col.push(color.r, color.g, color.b)
      this.uv.push(cell[0] + t.getX(i) * cell[2], cell[1] + t.getY(i) * cell[3])
    }
  }

  get empty() {
    return this.pos.length === 0
  }

  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.computeBoundingSphere()
    return g
  }
}
