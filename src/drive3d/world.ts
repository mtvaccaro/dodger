import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Calendar } from '../engine/calendar.ts'
import type { BlockFace, Dataset, Scene } from '../engine/types.ts'
import { curbPieces, indexScene, type CurbPiece, type CurbState, type SceneIndex } from './curbs.ts'
import { distToLine, hash01, leftOf, Line, toXY, vertexNormals, type XY } from './geom.ts'
import { DecorKind, WindowRooms, decorAtlas, windowRoomMaterial } from './windowRooms.ts'
import { tune } from './tuning.ts'
import { BRAND } from '../ui/colors.ts'
import {
  BULB_COLOR,
  HANUKKAH_BULB,
  bulbSprite,
  bulbTexture,
  currentDecor,
  doorTexture,
  porchGlowTexture,
  type Decor,
} from './holidays.ts'
import {
  Batch,
  LEAF_ATLAS_ROWS,
  cellUV,
  crossedCards,
  leafState,
  profileOf,
  treeAtlases,
  type Season,
} from './trees.ts'
import {
  BAY_M,
  FACADE_BAYS,
  FACADE_FLOORS,
  FLOOR_M,
  STOOP_U0,
  facadeTextures,
  stoopTexture,
  storefrontTextures,
} from './textures.ts'

/** One spelling for street names: "Berkeley Pl", "BERKELEY PLACE" and "7th Ave" vs "7 AVENUE" all match. */
function normStreet(name: string): string {
  const abbr: Record<string, string> = { PL: 'PLACE', ST: 'STREET', AVE: 'AVENUE', AV: 'AVENUE', W: 'WEST', E: 'EAST' }
  return name
    .toUpperCase()
    .replace(/[.']/g, '')
    .replace(/\b(\d+)(ST|ND|RD|TH)\b/g, '$1')
    .split(/\s+/)
    .map((w) => abbr[w] ?? w)
    .join(' ')
}

/** Sidewalk width and curb height, in meters. */
export const SIDEWALK_M = 4.2
const CURB_H = 0.15
const CHUNK_M = 150

/**
 * Curb paint, in the brand's map colors (see ui/colors.ts): legal green solid, sweep red dashed, no parking gray,
 * no sign data gray dashed, bare concrete for a curb nobody parks on.
 */
export const STATE_COLOR: Record<CurbState | 'none', string> = {
  good: BRAND.legal,
  soon: BRAND.sweep,
  no: BRAND.noParking,
  unknown: BRAND.unknown,
  none: BRAND.concrete,
}
/** Curb states drawn dashed, so green and red never differ by hue alone. */
const DASHED: ReadonlySet<CurbState | 'none'> = new Set(['soon', 'unknown'])
/** Dash and gap along a dashed curb, in meters. */
const DASH_M = 2.2
const GAP_M = 1.4

/**
 * Building tints, kept quiet on purpose: brownstone, brick and limestone pulled toward warm gray, so the only
 * saturated things on screen are the route, the curbs and your home.
 */
const PALETTE = {
  row: ['#7a685e', '#6e5d54', '#83706a', '#7d6259', '#8a7a6c', '#a59e93', '#958d84', '#665750'],
  apt: ['#8a847d', '#9d968c', '#7c766f', '#8a7068', '#948e88'],
  shop: ['#7d6259', '#83706a', '#9d968c', '#6e5d54'],
  other: ['#7f8185', '#8d8b86', '#73746f'],
} as const

/** Road half-width by street: avenues are wide, Park Slope's side streets are about 34 ft curb to curb. */
export function halfWidth(name: string, oneway: 1 | -1 | 0 | null = 0): number {
  // 4th Avenue: one wide two-way street, or (most of it) two one-way carriageways split by a median.
  if (/^4th Avenue/.test(name)) return oneway === 1 ? 6.5 : 11
  if (/Avenue|Prospect Park West|Flatbush|Plaza Street|Parkside/.test(name)) return 8
  return 5.2
}

const col = (hex: string, k = 1): [number, number, number] => {
  const c = new THREE.Color(hex)
  return [c.r * k, c.g * k, c.b * k]
}
type V = [number, number, number] // x east, height, y north
type RGB = [number, number, number]
/** Ambient occlusion by hand: walls darken toward the ground, so buildings sit on the street instead of floating. */
const AO_BASE = 0.5
const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k]
/** Colors for a wall quad running a (bottom) → b (bottom) → c (top) → d (top), darker at the foot. */
const wallAO = (c: RGB, h0: number, h1: number, H: number): RGB[] => {
  const k = (h: number) => AO_BASE + (1 - AO_BASE) * Math.min(1, Math.sqrt(h / Math.max(1, Math.min(H, 9))))
  return [shade(c, k(h0)), shade(c, k(h0)), shade(c, k(h1)), shade(c, k(h1))]
}

/** Accumulates indexed quads with flat normals, vertex colors and UVs. */
class Mesher {
  pos: number[] = []
  nor: number[] = []
  col: number[] = []
  uv: number[] = []
  idx: number[] = []

  /** a, b, c, d go around the quad. */
  quad(a: V, b: V, c: V, d: V, color: RGB | RGB[], uv?: [number, number][]) {
    const base = this.pos.length / 3
    // Diagonals, so a quad folded into a triangle (a === d) still gets a normal.
    const ux = c[0] - a[0],
      uy = c[1] - a[1],
      uz = -(c[2] - a[2])
    const vx = d[0] - b[0],
      vy = d[1] - b[1],
      vz = -(d[2] - b[2])
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const nl = Math.hypot(nx, ny, nz) || 1
    nx /= nl
    ny /= nl
    nz /= nl
    for (const [i, p] of [a, b, c, d].entries()) {
      this.pos.push(p[0], p[1], -p[2])
      this.nor.push(nx, ny, nz)
      this.col.push(...(Array.isArray(color[0]) ? (color as RGB[])[i] : (color as RGB)))
      const t = uv?.[i] ?? [0.01, 0.01]
      this.uv.push(t[0], t[1])
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** A strip along a polyline from offset o0 at height h0 to offset o1 at height h1 (left = positive). */
  ribbon(pts: XY[], o0: number, o1: number, h0: number, h1: number, color: [number, number, number]) {
    if (pts.length < 2) return
    const ns = vertexNormals(pts)
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1], pts[i]]
      const [np, nq] = [ns[i - 1], ns[i]]
      this.quad(
        [p[0] + np[0] * o0, h0, p[1] + np[1] * o0],
        [q[0] + nq[0] * o0, h0, q[1] + nq[1] * o0],
        [q[0] + nq[0] * o1, h1, q[1] + nq[1] * o1],
        [p[0] + np[0] * o1, h1, p[1] + np[1] * o1],
        color,
      )
    }
  }

  get empty() {
    return this.idx.length === 0
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    return g
  }
}

/** A box in a street's frame: across s0..s1 along t, d0..d1 out along n, height h0..h1, minus `skip` faces. */
function box(
  m: Mesher,
  p: XY,
  t: XY,
  n: XY,
  [s0, s1]: [number, number],
  [d0, d1]: [number, number],
  [h0, h1]: [number, number],
  color: [number, number, number],
  skip: { back?: boolean; bottom?: boolean } = { bottom: true },
) {
  const at = (s: number, d: number, h: number): V => [p[0] + t[0] * s + n[0] * d, h, p[1] + t[1] * s + n[1] * d]
  m.quad(at(s0, d0, h0), at(s1, d0, h0), at(s1, d0, h1), at(s0, d0, h1), color) // front
  m.quad(at(s0, d0, h1), at(s1, d0, h1), at(s1, d1, h1), at(s0, d1, h1), color) // top
  m.quad(at(s0, d1, h0), at(s0, d0, h0), at(s0, d0, h1), at(s0, d1, h1), color)
  m.quad(at(s1, d0, h0), at(s1, d1, h0), at(s1, d1, h1), at(s1, d0, h1), color)
  if (!skip.back) m.quad(at(s1, d1, h0), at(s0, d1, h0), at(s0, d1, h1), at(s1, d1, h1), color)
}

const WHITE: RGB = [1, 1, 1]
const GLOW_DIM: RGB = [0.45, 0.45, 0.45]
/** Christmas strand colors: red, gold, blue, green, warm white. */
const MULTI: RGB[] = [
  [1, 0.25, 0.18],
  [1, 0.75, 0.3],
  [0.3, 0.55, 1],
  [0.35, 0.95, 0.45],
  [1, 0.9, 0.7],
]
/** Hanukkah strand colors: blue and white. */
const BLUE_WHITE: RGB[] = [
  [0.35, 0.6, 1],
  [1, 1, 1],
]

const bulbMaterial = (color: string, map = bulbTexture(color)) =>
  new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  })

/**
 * About how many Park Slope storefronts are open at an hour: nearly all in the day, fewer through the evening, the
 * bars and delis late, almost none overnight.
 */
export function shopsOpen(h: number): number {
  if (h >= 9 && h < 19) return 0.95
  if (h >= 7 && h < 9) return 0.45
  if (h >= 19 && h < 21) return 0.7
  if (h >= 21 && h < 22) return 0.4
  if (h >= 22 || h < 2) return tune.shopsOpenLate
  return 0.04
}

/** Decorations in the built street, counted for the tuning panel. */
export type DecorStats = {
  houses: number
  trees: number
  menorahs: number
  strands: number
  wreaths: number
  rails: number
}

type Chunk = {
  key: string
  segs: number[]
  lots: number[]
  hydrants: number[]
  trees: number[]
  group: THREE.Group | null
  /** The trees, rebuilt on their own when the season moves. */
  treeGroup: THREE.Group | null
  treeKey: string
  /** What the last build put up, for the tuning panel. */
  stats?: DecorStats
}

/** The covered neighborhoods as 3D chunks, built around the car as it drives and dropped behind it. */
export class World {
  readonly root = new THREE.Group()
  readonly lines: Line[]
  readonly halfW: number[]
  readonly faces: Map<string, BlockFace>
  readonly idx: SceneIndex
  private pieces = new Map<string, CurbPiece[]>()
  private chunks = new Map<string, Chunk>()
  private trims: [number, number][]
  private median: [boolean, boolean][]
  private mats: {
    plain: THREE.Material
    facade: THREE.Material
    store: THREE.Material
    storeClosed: THREE.Material
    stoop: THREE.Material
    door: THREE.MeshLambertMaterial
    rooms: THREE.ShaderMaterial
    porch: THREE.MeshBasicMaterial
    bulbs: THREE.MeshBasicMaterial
    blueBulbs: THREE.MeshBasicMaterial
    colorBulbs: THREE.PointsMaterial
    street: THREE.MeshLambertMaterial
    info: THREE.Material
    overlay: THREE.Material
  }
  private hydrantGeo: THREE.BufferGeometry
  private hydrantMat: THREE.Material
  private cards = crossedCards()
  private treeMats = (() => {
    const { bark, leaves } = treeAtlases()
    // Alpha to coverage gives the twigs soft, antialiased edges without sorting thousands of transparent cards.
    const card = (map: THREE.Texture, offset = 0) =>
      new THREE.MeshLambertMaterial({
        map,
        vertexColors: true,
        side: THREE.DoubleSide,
        alphaTest: 0.35,
        alphaToCoverage: true,
        polygonOffset: offset !== 0,
        polygonOffsetFactor: offset,
      })
    return { bark: card(bark), leaves: card(leaves, -1) }
  })()
  /** Street trees are off by default: they add motion right along the curbs you're reading. `?trees` shows them. */
  showTrees = false
  private seasonKey = ''
  private treeSeason: Season = { spring: 0, fall: 0 }

  readonly ds: Dataset
  readonly scene: Scene

  /** Holiday decorations in the windows, on doors and on stoops. */
  decor: Decor
  private door: ReturnType<typeof doorTexture>

  constructor(ds: Dataset, scene: Scene, cal: Calendar, now: Date, opts: { decor?: Decor } = {}) {
    this.decor = opts.decor ?? currentDecor(null, now)
    this.door = doorTexture(this.decor.holiday)
    this.ds = ds
    this.scene = scene
    this.lines = ds.segments.map((sg) => new Line(sg.nodes.map((i) => toXY(ds.nodes[i]))))
    this.halfW = ds.segments.map((sg) => halfWidth(sg.name, sg.oneway))
    const names = new Map<string, number>()
    this.streetOf = ds.segments.map((sg) => {
      if (!names.has(sg.name)) names.set(sg.name, names.size)
      return names.get(sg.name)!
    })
    this.faces = new Map(ds.blockFaces.map((f) => [f.id, f]))
    this.idx = indexScene(scene)
    for (const f of ds.blockFaces)
      this.pieces.set(f.id, curbPieces(f, ds.segments[f.segment].lengthM, this.idx, now, cal))

    // Where each street's sidewalks stop short of a crossing street.
    const atNode = new Map<number, number[]>()
    ds.segments.forEach((sg, i) => {
      if (sg.oneway === null) return
      for (const n of [sg.nodes[0], sg.nodes.at(-1)!]) atNode.set(n, [...(atNode.get(n) ?? []), i])
    })
    const trimAt = (node: number, self: number) => {
      const others = (atNode.get(node) ?? []).filter((i) => i !== self)
      if (others.length === 0) return 0
      // A street that just continues (one other piece, same name) needs no gap.
      if (others.length === 1 && ds.segments[others[0]].name === ds.segments[self].name) return 0
      return Math.max(...others.map((i) => this.halfW[i]))
    }
    this.trims = ds.segments.map((sg, i) =>
      sg.oneway === null ? [0, 0] : [trimAt(sg.nodes[0], i), trimAt(sg.nodes.at(-1)!, i)],
    )

    // Divided roads (4th Avenue) are two one-way carriageways: the side facing the other one is a median, with no
    // sidewalk or curb.
    const byName = new Map<string, number[]>()
    ds.segments.forEach(
      (sg, i) => sg.oneway !== null && sg.name && byName.set(sg.name, [...(byName.get(sg.name) ?? []), i]),
    )
    this.median = ds.segments.map((sg, i) => {
      const out: [boolean, boolean] = [false, false]
      if (sg.oneway !== 1) return out
      const { p, t } = this.lines[i].at(this.lines[i].length / 2)
      const n = leftOf(t)
      for (const [k, sgn] of [
        [0, 1],
        [1, -1],
      ] as const) {
        const reach = this.halfW[i] + SIDEWALK_M + 6
        const q: XY = [p[0] + n[0] * reach * sgn, p[1] + n[1] * reach * sgn]
        out[k] = (byName.get(sg.name) ?? []).some((j) => j !== i && distToLine(this.lines[j], q) < this.halfW[j] + 3)
      }
      return out
    })

    const chunk = (xy: XY) => {
      const key = `${Math.floor(xy[0] / CHUNK_M)},${Math.floor(xy[1] / CHUNK_M)}`
      let c = this.chunks.get(key)
      if (!c)
        this.chunks.set(
          key,
          (c = { key, segs: [], lots: [], hydrants: [], trees: [], group: null, treeGroup: null, treeKey: '' }),
        )
      return c
    }
    ds.segments.forEach((sg, i) => {
      if (sg.oneway !== null) chunk(this.lines[i].at(this.lines[i].length / 2).p).segs.push(i)
    })
    scene.lots.forEach((l, i) => this.lines[l[0]] && chunk(this.lines[l[0]].at(l[2]).p).lots.push(i))
    scene.hydrants.forEach((h, i) => this.lines[h[0]] && chunk(this.lines[h[0]].at(h[2]).p).hydrants.push(i))
    ;(scene.trees ?? []).forEach((tr, i) => this.lines[tr[0]] && chunk(this.lines[tr[0]].at(tr[2]).p).trees.push(i))

    const facade = facadeTextures(tune.litWindowShare)
    const store = storefrontTextures()
    this.mats = {
      plain: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      street: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      stoop: new THREE.MeshLambertMaterial({ vertexColors: true, map: stoopTexture(), side: THREE.DoubleSide }),
      door: new THREE.MeshLambertMaterial({
        map: this.door?.tex ?? null,
        emissiveMap: this.door?.glow ?? null,
        emissive: this.door?.glow ? 0xffffff : 0x000000,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      }),
      rooms: windowRoomMaterial(decorAtlas(this.decor.hanukkahNight || 8)),
      porch: new THREE.MeshBasicMaterial({
        map: porchGlowTexture(),
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      // Steady, not twinkling: points of light that don't pull the eye off the curb.
      bulbs: bulbMaterial(BULB_COLOR[this.decor.holiday!] ?? '#ffe2b0'),
      blueBulbs: bulbMaterial(HANUKKAH_BULB),
      colorBulbs: new THREE.PointsMaterial({
        map: bulbSprite(),
        size: tune.bulbSize,
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      facade: new THREE.MeshLambertMaterial({
        vertexColors: true,
        map: facade.map,
        emissiveMap: facade.emissive,
        emissive: '#ffffff',
        side: THREE.DoubleSide,
      }),
      store: new THREE.MeshLambertMaterial({
        vertexColors: true,
        map: store.map,
        emissiveMap: store.emissive,
        emissive: '#ffffff',
        side: THREE.DoubleSide,
      }),
      // A closed shop: only a dim security light at the back.
      storeClosed: new THREE.MeshLambertMaterial({
        vertexColors: true,
        map: store.map,
        emissiveMap: store.emissive,
        emissive: '#ffffff',
        side: THREE.DoubleSide,
      }),
      // Curb states: unlit and exact, so green, yellow and red read the same in any light.
      info: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }),
      overlay: new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: tune.laneTint,
        toneMapped: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    }
    const body = new THREE.CylinderGeometry(0.17, 0.2, 0.62, 10).translate(0, 0.31, 0)
    const cap = new THREE.SphereGeometry(0.19, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.62, 0)
    const nozzle = new THREE.CylinderGeometry(0.07, 0.07, 0.56, 8).rotateZ(Math.PI / 2).translate(0, 0.42, 0)
    const g = mergeGeometries([body.toNonIndexed(), cap.toNonIndexed(), nozzle.toNonIndexed()])
    this.hydrantGeo = g
    this.hydrantMat = new THREE.MeshLambertMaterial({ color: '#d23a2a' })

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#141618' }),
    )
    ground.position.y = -0.02
    this.root.add(ground)
  }

  /** Curb stretches of a face, from its first node. */
  curb(faceId: string): CurbPiece[] {
    return this.pieces.get(faceId) ?? []
  }

  /** Meters along the face's segment geometry for meters along the dataset's segment length. */
  scale(seg: number): number {
    return this.lines[seg].length / (this.ds.segments[seg].lengthM || 1)
  }

  /**
   * Where a lot's building stands, in its street's frame: p on the centerline, t along the street, n out toward the
   * building; the facade is d0 out, `depth` deep, `w` wide and H tall.
   */
  lotFrame(li: number) {
    const [seg, side, along, frontLine, front, depth, floors, kindIx] = this.scene.lots[li]
    const line = this.lines[seg]
    if (!line) return null
    const kind = this.scene.kinds[kindIx]
    const { p, t } = line.at(along * this.scale(seg))
    const sgn = side === 0 ? 1 : -1
    const n: XY = [-t[1] * sgn, t[0] * sgn]
    const row = kind === 'row'
    // Row houses sit behind a front yard deep enough for the stoop, with the parlor floor a stoop's height up.
    const d0 = Math.max(frontLine, this.halfW[seg] + SIDEWALK_M + 0.3) + (row ? 2.9 : 0.15)
    const ground = row ? 1.65 : 0.3
    const fit = this.fitLot(li, seg, p, t, n, d0, front, depth)
    if (!fit) return null
    const c: XY = [p[0] + t[0] * fit.shift, p[1] + t[1] * fit.shift]
    return { seg, side, along, kind, p: c, t, n, d0, ground, H: floors * FLOOR_M + ground, depth: fit.depth, w: fit.w }
  }

  /** Each segment's street, as a number, so a lot ignores every piece of its own street. */
  private streetOf: number[]
  private fits = new Map<number, { w: number; depth: number; shift: number } | null>()
  private roadGrid: Map<string, number[]> | null = null
  private static ROAD_CELL = 12

  /** Points every 2 m along every drivable street, with how far the roadway and sidewalk reach, binned by cell. */
  private roads() {
    if (this.roadGrid) return this.roadGrid
    const grid = new Map<string, number[]>()
    const C = World.ROAD_CELL
    this.lines.forEach((line, seg) => {
      // Streets only: the data also has footpaths, which buildings may sit beside.
      if (this.ds.segments[seg].oneway === null) return
      const reach = this.halfW[seg] + SIDEWALK_M
      for (let m = 0; m <= line.length; m += 2) {
        const { p } = line.at(m)
        const k = `${Math.floor(p[0] / C)},${Math.floor(p[1] / C)}`
        let a = grid.get(k)
        if (!a) grid.set(k, (a = []))
        a.push(p[0], p[1], reach, this.streetOf[seg])
      }
    })
    return (this.roadGrid = grid)
  }

  /**
   * Trim a building so it stays off other streets. Lots are drawn as rectangles off their own street, which is fine
   * on a straight block, but a wide lot on a curve or a corner (Plaza Street) would otherwise reach across the next
   * street's roadway. Narrows it to the clear stretch around its middle and stops its depth at the first road.
   */
  private fitLot(li: number, seg: number, p: XY, t: XY, n: XY, d0: number, w: number, depth: number) {
    const cached = this.fits.get(li)
    if (cached !== undefined) return cached
    const grid = this.roads()
    const C = World.ROAD_CELL
    // A street is often several segments within one block; none of its own street's segments count.
    const own = this.streetOf[seg]
    const blocked = (s: number, d: number) => {
      const x = p[0] + t[0] * s + n[0] * d
      const y = p[1] + t[1] * s + n[1] * d
      const cx = Math.floor(x / C)
      const cy = Math.floor(y / C)
      for (let i = cx - 1; i <= cx + 1; i++)
        for (let j = cy - 1; j <= cy + 1; j++) {
          const a = grid.get(`${i},${j}`)
          if (!a) continue
          for (let k = 0; k < a.length; k += 4)
            if (a[k + 3] !== own && Math.hypot(a[k] - x, a[k + 1] - y) < a[k + 2]) return true
        }
      return false
    }
    // Free depth for each 2 m column across the front.
    const cols: { s: number; free: number }[] = []
    for (let s = -w / 2 + 0.5; s <= w / 2 - 0.5 + 1e-6; s += Math.max(1, Math.min(2, w / 4))) {
      let free = depth
      for (let d = 0; d <= depth; d += 2)
        if (blocked(s, d0 + d)) {
          free = d - 1
          break
        }
      cols.push({ s, free })
    }
    // Keep the longest clear run of columns (a corner house loses only the strip over the cross street's sidewalk)
    // and center the building on it.
    let best: [number, number] | null = null
    let start = -1
    for (let i = 0; i <= cols.length; i++) {
      const ok = i < cols.length && cols[i].free >= 6
      if (ok && start < 0) start = i
      if (!ok && start >= 0) {
        if (!best || i - start > best[1] - best[0]) best = [start, i]
        start = -1
      }
    }
    let fit: { w: number; depth: number; shift: number } | null = null
    if (best) {
      const run = cols.slice(best[0], best[1])
      const step = cols.length > 1 ? cols[1].s - cols[0].s : w
      const a = best[0] === 0 ? -w / 2 : run[0].s - step / 2
      const b = best[1] === cols.length ? w / 2 : run[run.length - 1].s + step / 2
      if (b - a >= 3) fit = { w: b - a, depth: Math.min(depth, ...run.map((c) => c.free)), shift: (a + b) / 2 }
    }
    this.fits.set(li, fit)
    return fit
  }

  /** A building's tint (linear RGB), as its facade is drawn. */
  tintOf(li: number): RGB {
    const [seg, side, along, , , , , kindIx] = this.scene.lots[li]
    const pal = PALETTE[this.scene.kinds[kindIx]]
    return col(pal[Math.floor(hash01(seg, along, side) * pal.length)])
  }

  /** The building at a street address ("208 Berkeley Pl", "284 11th Street"), matched against PLUTO's. */
  lotByAddress(address: string): number | null {
    const m = /^\s*([\d-]+[A-Z]?)\s+(.+?)\s*(,.*)?$/i.exec(address)
    if (!m) return null
    const num = m[1].toUpperCase()
    const street = normStreet(m[2])
    const si = this.scene.streets.findIndex((x) => normStreet(x) === street)
    if (si < 0) return null
    const i = this.scene.addresses.findIndex(([n, s]) => s === si && n === num)
    return i < 0 ? null : i
  }

  /** The building nearest a point (its middle, not its lot's centroid), within 60 m. */
  nearestLot(xy: XY): number | null {
    let best: number | null = null
    let bestD = 60
    this.scene.lots.forEach((_, li) => {
      const f = this.lotFrame(li)
      if (!f) return
      const mid = f.d0 + f.depth / 2
      const d = Math.hypot(f.p[0] + f.n[0] * mid - xy[0], f.p[1] + f.n[1] * mid - xy[1])
      if (d < bestD) {
        bestD = d
        best = li
      }
    })
    return best
  }

  /** Build chunks near the car and drop far ones. Builds at most `budget` per call so a frame never stalls. */
  /** Lit windows: full at night, a few left on by day. */
  private night = 0

  setNight(k: number) {
    this.night = k
    ;(this.mats.facade as THREE.MeshLambertMaterial).emissiveIntensity = (0.06 + 0.94 * k) * tune.windowGlow
    ;(this.mats.store as THREE.MeshLambertMaterial).emissiveIntensity = (0.04 + 0.96 * k) * tune.storeGlow
    ;(this.mats.storeClosed as THREE.MeshLambertMaterial).emissiveIntensity = 0.06 * k
    // Holiday lights and porch glow come up with the dark.
    this.mats.door.emissiveIntensity = (0.1 + 0.9 * k) * tune.lightsBrightness
    this.mats.porch.opacity = tune.porchGlow * k
    this.mats.rooms.uniforms.uNight.value = k
    this.mats.rooms.uniforms.uDay.value = 1 - 0.85 * k
    for (const m of [this.mats.bulbs, this.mats.blueBulbs, this.mats.colorBulbs])
      m.opacity = Math.min(1, (0.3 + 0.7 * k) * tune.lightsBrightness)
  }

  /** Switch holidays (or their tuning): swap the door, bulb and window art, then rebuild the street around the car. */
  setDecor(decor: Decor) {
    this.decor = decor
    this.door = doorTexture(decor.holiday)
    const door = this.mats.door
    door.map = this.door?.tex ?? null
    door.emissiveMap = this.door?.glow ?? null
    door.emissive.set(this.door?.glow ? 0xffffff : 0x000000)
    door.needsUpdate = true
    this.mats.bulbs.map = bulbTexture(BULB_COLOR[decor.holiday!] ?? '#ffe2b0')
    this.mats.bulbs.needsUpdate = true
    this.mats.rooms.uniforms.uAtlas.value = decorAtlas(decor.hanukkahNight || 8)
    this.rebuild()
  }

  /** Drop every built chunk; update() rebuilds them nearest first. */
  rebuild() {
    for (const c of this.chunks.values()) {
      if (!c.group) continue
      this.root.remove(c.group)
      c.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
      c.group = c.treeGroup = null
    }
  }

  /** Decorations across the street built around the car right now. */
  decorStats(): DecorStats {
    const t: DecorStats = { houses: 0, trees: 0, menorahs: 0, strands: 0, wreaths: 0, rails: 0 }
    for (const c of this.chunks.values())
      if (c.group && c.stats) for (const k of Object.keys(t) as (keyof DecorStats)[]) t[k] += c.stats[k]
    return t
  }

  /** Share of shops open now, from the hour (0-24, New York time). */
  private openShare = 0.95

  /** Set the hour for shop hours; rebuilds the street when it moves into a different band. */
  setHour(h: number) {
    const share = shopsOpen(h)
    if (share === this.openShare) return
    this.openShare = share
    this.rebuild()
  }

  /** Apply tuning that changes materials only, no rebuild. */
  applyTune() {
    this.mats.colorBulbs.size = tune.bulbSize
    ;(this.mats.overlay as THREE.MeshBasicMaterial).opacity = tune.laneTint
    this.mats.rooms.uniforms.uLampOff.value = tune.lampOffShare
    this.setNight(this.night)
  }

  /** Which decoration, if any, a house puts in its window: a few houses, never most. */
  private windowDecor(roll: number, pick: number, rate: number): DecorKind | null {
    if (roll >= rate) return null
    const { holiday, hanukkahNight } = this.decor
    if (holiday === 'winter') return hanukkahNight && pick < tune.menorahShare ? DecorKind.Menorah : DecorKind.Tree
    if (hanukkahNight) return DecorKind.Menorah
    if (holiday === 'halloween') return DecorKind.Pumpkin
    return null
  }

  /** Street surfaces are tuned dark for night; by day they lift toward real asphalt and concrete. */
  setDaylight(k: number) {
    this.mats.street.color.setScalar(1 + 1.25 * k)
  }

  update(car: XY, budget = 2) {
    const want: { c: Chunk; d: number }[] = []
    const stale: { c: Chunk; d: number }[] = []
    for (const c of this.chunks.values()) {
      const [cx, cy] = c.key.split(',').map(Number)
      const d = Math.hypot((cx + 0.5) * CHUNK_M - car[0], (cy + 0.5) * CHUNK_M - car[1])
      if (c.group && d > tune.drawDistance + 200) {
        this.root.remove(c.group)
        c.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
        c.group = c.treeGroup = null
      } else if (!c.group && d < tune.drawDistance) want.push({ c, d })
      else if (c.group && c.treeKey !== this.seasonKey) stale.push({ c, d })
    }
    want.sort((a, b) => a.d - b.d)
    for (const { c } of want.slice(0, budget)) {
      this.root.add((c.group = this.buildChunk(c)))
      this.buildTrees(c)
    }
    // The season moved (the weather came in, or a day passed): regrow the trees nearest first, a few a frame.
    stale.sort((a, b) => a.d - b.d)
    for (const { c } of stale.slice(0, budget)) this.buildTrees(c)
    return want.length - Math.min(budget, want.length)
  }

  /** Set where the season is for the trees; loaded chunks regrow theirs over the next frames. */
  setSeason(s: Season) {
    this.treeSeason = s
    this.seasonKey = `${Math.round(s.spring)},${Math.round(s.fall)}`
  }

  /** Street trees by species: crossed cards with the branches drawn on, and a leaf layer as full as the season says. */
  private buildTrees(c: Chunk) {
    if (c.treeGroup) {
      c.group!.remove(c.treeGroup)
      c.treeGroup.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    }
    c.treeKey = this.seasonKey
    c.treeGroup = null
    if (!this.showTrees || !c.trees.length) return
    const bark = new Batch()
    const leaves = new Batch()
    const m4 = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const Y = new THREE.Vector3(0, 1, 0)
    const states = new Map<string, ReturnType<typeof leafState>>()
    for (const ti of c.trees) {
      const [seg, side, along, dbh, si] = this.scene.trees[ti]
      const name = this.scene.treeSpecies?.[si] ?? ''
      const prof = profileOf(name)
      let st = states.get(name)
      if (!st) states.set(name, (st = leafState(prof, this.treeSeason)))
      const { p, t } = this.lines[seg].at(along * this.scale(seg))
      const n = leftOf(t)
      const off = (this.halfW[seg] + 1.3) * (side === 0 ? 1 : -1)
      const jitter = hash01(seg, along, 7)
      // A little smaller than life, so crowns frame the block instead of walling it off.
      const h = Math.min(11, 5.5 + dbh * 0.22) * (prof.size ?? 1) * (0.92 + jitter * 0.16)
      m4.compose(
        new THREE.Vector3(p[0] + n[0] * off, CURB_H, -(p[1] + n[1] * off)),
        q.setFromAxisAngle(Y, jitter * Math.PI),
        new THREE.Vector3(h * 0.5, h, h * 0.5),
      )
      const variant = Math.floor(jitter * 7)
      bark.add(
        this.cards,
        m4,
        new THREE.Color(prof.bark).lerp(new THREE.Color('#8a837b'), 0.45).multiplyScalar(1.3),
        cellUV(prof.form, variant),
      )
      if (st.density > 0.05) {
        const leaf = st.color.clone().offsetHSL((jitter - 0.5) * 0.03, 0, (jitter - 0.5) * 0.05)
        leaves.add(this.cards, m4, leaf, cellUV(prof.form, variant, st.density > 0.55 ? 0 : 1, LEAF_ATLAS_ROWS))
      }
    }
    const g = new THREE.Group()
    if (!bark.empty) g.add(new THREE.Mesh(bark.build(), this.treeMats.bark))
    if (!leaves.empty) g.add(new THREE.Mesh(leaves.build(), this.treeMats.leaves))
    c.treeGroup = g
    c.group!.add(g)
  }

  /** Build every chunk near a point right away, before the first frame. */
  prime(car: XY) {
    while (this.update(car, 64) > 0);
  }

  private buildChunk(c: Chunk): THREE.Group {
    const stats: DecorStats = { houses: 0, trees: 0, menorahs: 0, strands: 0, wreaths: 0, rails: 0 }
    c.stats = stats
    const plain = new Mesher()
    const facade = new Mesher()
    const store = new Mesher()
    const storeClosed = new Mesher()
    const stoop = new Mesher()
    const doors = new Mesher()
    const rooms = new WindowRooms()
    // Bulbs on strands are points, which face the camera: a facade is seen nearly edge-on from the street, and
    // anything flat on it shrinks to nothing.
    const bulbPos: number[] = []
    const bulbCol: number[] = []
    const strand = (from: V, to: V, spacing: number, colors: RGB[]) => {
      const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
      const count = Math.max(2, Math.round(len / spacing))
      for (let i = 0; i <= count; i++) {
        const f = i / count
        bulbPos.push(
          from[0] + (to[0] - from[0]) * f,
          from[1] + (to[1] - from[1]) * f,
          -(from[2] + (to[2] - from[2]) * f),
        )
        bulbCol.push(...colors[(bulbPos.length / 3) % colors.length])
      }
    }
    const porch = new Mesher()
    const bulbs = new Mesher()
    const blueBulbs = new Mesher()
    const overlay = new Mesher()
    const info = new Mesher()
    // Street surfaces get their own material, so daylight can lift the asphalt without touching the buildings.
    const street = new Mesher()
    const road = col('#26282c')
    const walk = col('#4b4d51')
    const yellow = col('#575038')
    const white = col('#4f5257')

    for (const i of c.segs) {
      const sg = this.ds.segments[i]
      const line = this.lines[i]
      const hw = this.halfW[i]
      const [t0, t1] = this.trims[i]
      street.ribbon(line.pts, -hw, hw, 0, 0, road)
      // Intersection pad so skewed crossings have no gaps.
      for (const end of [0, line.length]) {
        const { p } = line.at(end)
        const r = hw * 1.05
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2
          const b = ((k + 1) / 12) * Math.PI * 2
          street.quad(
            [p[0], 0.002, p[1]],
            [p[0] + Math.cos(a) * r, 0.002, p[1] + Math.sin(a) * r],
            [p[0] + Math.cos(b) * r, 0.002, p[1] + Math.sin(b) * r],
            [p[0], 0.002, p[1]],
            road,
          )
        }
      }
      if (sg.oneway === 0) {
        street.ribbon(line.slice(t0, line.length - t1), 0.08, 0.2, 0.01, 0.01, yellow)
        street.ribbon(line.slice(t0, line.length - t1), -0.2, -0.08, 0.01, 0.01, yellow)
      }
      // Crosswalk stripes where the street meets a crossing.
      for (const [trim, from] of [
        [t0, true],
        [t1, false],
      ] as const) {
        if (trim <= 0) continue
        const { p, t } = line.at(from ? trim + 0.6 : line.length - trim - 0.6)
        const dir = from ? 1 : -1
        const n = leftOf(t)
        for (let s = -hw + 0.4; s < hw - 0.4; s += 1.1) {
          const a: XY = [p[0] + n[0] * s, p[1] + n[1] * s]
          const len = 2.8 * dir
          street.quad(
            [a[0], 0.012, a[1]],
            [a[0] + n[0] * 0.55, 0.012, a[1] + n[1] * 0.55],
            [a[0] + n[0] * 0.55 + t[0] * len, 0.012, a[1] + n[1] * 0.55 + t[1] * len],
            [a[0] + t[0] * len, 0.012, a[1] + t[1] * len],
            white,
          )
        }
      }
      for (const side of ['L', 'R'] as const) {
        const sgn = side === 'L' ? 1 : -1
        if (this.median[i][side === 'L' ? 0 : 1]) {
          // Planted median strip between the carriageways.
          street.ribbon(
            line.slice(t0, line.length - t1),
            sgn * (hw + 0.4),
            sgn * (hw + 2.2),
            CURB_H,
            CURB_H,
            col('#262c24'),
          )
          continue
        }
        const span = line.slice(t0, line.length - t1)
        // Sidewalk (raised) and its curb face, then the curb painted by what you can do there.
        street.ribbon(span, sgn * (hw + 0.25), sgn * (hw + SIDEWALK_M), CURB_H, CURB_H, walk)
        const face = this.faces.get(`${i}${side}`)
        const k = this.scale(i)
        const pieces = face
          ? this.curb(face.id)
          : [{ lo: 0, hi: sg.lengthM, state: 'none' as const, label: '', detail: '' }]
        for (const pc of pieces) {
          const lo = Math.max(t0, pc.lo * k)
          const hi = Math.min(line.length - t1, pc.hi * k)
          if (hi - lo < 0.05) continue
          const cc = col(STATE_COLOR[pc.state])
          // Sweeps and unknown curbs in dashes, the rest solid.
          const runs: [number, number][] = []
          if (DASHED.has(pc.state)) for (let d = lo; d < hi; d += DASH_M + GAP_M) runs.push([d, Math.min(d + DASH_M, hi)])
          else runs.push([lo, hi])
          for (const [a, b] of runs) {
            const pts = line.slice(a, b)
            if (pts.length < 2) continue
            info.ribbon(pts, sgn * hw, sgn * hw, 0, CURB_H, cc)
            info.ribbon(pts, sgn * hw, sgn * (hw + 0.25), CURB_H, CURB_H, cc)
            // The parking lane, tinted, so you can read the curb from far back.
            if (pc.state !== 'none') overlay.ribbon(pts, sgn * (hw - 2.3), sgn * (hw - 0.02), 0.03, 0.03, cc)
          }
        }
      }
    }

    for (const li of c.lots) {
      const f = this.lotFrame(li)
      if (!f) continue
      const { seg, side, along, kind, p, t, n, d0, ground, H, depth, w } = f
      const sgn = side === 0 ? 1 : -1
      const row = kind === 'row'
      const pal = PALETTE[kind]
      if (kind !== 'shop') stats.houses++
      const tint = this.tintOf(li)
      const s0 = -w / 2
      const s1 = w / 2
      // Facade with windows, sized so each bay and floor keeps its real proportions.
      const at = (s: number, d: number, h: number): V => [p[0] + t[0] * s + n[0] * d, h, p[1] + t[1] * s + n[1] * d]
      const u1 = w / (BAY_M * FACADE_BAYS)
      // Start each building on a different bay, so lit windows (and holiday ones) don't repeat house to house.
      const uo = Math.floor(hash01(seg, along, 23) * FACADE_BAYS) / FACADE_BAYS
      const v0 = kind === 'shop' ? 3.6 : ground
      const v1 = (H - v0) / (FLOOR_M * FACADE_FLOORS)
      const flip = sgn === 1
      facade.quad(
        at(flip ? s1 : s0, d0, v0),
        at(flip ? s0 : s1, d0, v0),
        at(flip ? s0 : s1, d0, H),
        at(flip ? s1 : s0, d0, H),
        wallAO(tint, v0, H, H),
        [
          [uo, 0],
          [uo + u1, 0],
          [uo + u1, v1],
          [uo, v1],
        ],
      )
      // Decorated windows: each floor is its own household (a brownstone is often three), so each rolls for itself,
      // and one that decorates puts a tree or menorah in one window, set back in a room with depth.
      if (kind !== 'shop' && (this.decor.holiday !== null || this.decor.hanukkahNight > 0)) {
        const S = flip ? s1 : s0
        const dir = flip ? -1 : 1
        const half = (0.46 * BAY_M - (6 / 128) * BAY_M) / 2
        const gw = half * 2
        const gh = 1.684
        const doorA = s1 - 2.05 - 0.3
        const doorB = s1 - 0.35 + 0.3
        const floors = Math.min(row ? 3 : 6, Math.floor((H - v0) / FLOOR_M))
        for (let fb = 0; fb < floors; fb++) {
          const salt = along * 7.13 + fb * 101
          const dk = this.windowDecor(
            hash01(seg, salt, 31),
            hash01(seg, salt, 37),
            row ? tune.windowRateRow : tune.windowRateApt,
          )
          if (dk === null) continue
          const gy = v0 + fb * FLOOR_M + 0.758
          if (gy + gh > H - 1) break
          const spots: number[] = []
          for (let k = Math.floor(uo * FACADE_BAYS) - 1; k <= Math.ceil((uo + u1) * FACADE_BAYS) + 1; k++) {
            const sc = S + dir * (k + 0.5 - uo * FACADE_BAYS) * BAY_M
            if (sc - half < s0 + 0.1 || sc + half > s1 - 0.1) continue
            if (fb === 0 && row && w > 4 && sc + half > doorA && sc - half < doorB) continue
            spots.push(sc)
          }
          if (!spots.length) continue
          const sc = spots[Math.floor(hash01(seg, salt, 41) * spots.length)]
          const wv = (s: number, h: number): [number, number, number] => {
            const v = at(s, d0 - 0.012, h)
            return [v[0], v[1], -v[2]]
          }
          const r1 = hash01(seg, salt, 47)
          const r2 = hash01(seg, salt, 53)
          const setback =
            dk === DecorKind.Tree
              ? tune.treeSetbackMin + r1 * Math.max(0, tune.treeSetbackMax - tune.treeSetbackMin)
              : 0.1
          // Most trees stand in the window; one in four is off to the side, half behind the wall.
          const off = tune.treeOffCenterShare
          const x = dk === DecorKind.Tree && r2 < off ? (r2 < off / 2 ? -0.1 : gw + 0.1) : gw * (0.3 + r2 * 0.4)
          // Most households with a tree also string colored lights around that window: what you see from the car.
          const strandRoll = hash01(seg, salt, 61)
          const strandColors =
            dk === DecorKind.Tree && strandRoll < tune.treeStrandShare
              ? MULTI
              : dk === DecorKind.Menorah && strandRoll < tune.menorahStrandShare
                ? BLUE_WHITE
                : null
          if (strandColors) {
            stats.strands++
            // Tight to the wall and outside the frame: any farther out and, seen at a slant, the bulbs slide over the
            // glass and hide what's inside.
            const z = d0 - 0.06
            const m = 0.2
            const xa = sc - half - m
            const xb = sc + half + m
            const ya = gy - m
            const yb = gy + gh + m
            const run = (sa: number, ha: number, sb: number, hb: number) =>
              strand(at(sa, z, ha), at(sb, z, hb), 0.17, strandColors)
            run(xa, ya, xa, yb)
            run(xa, yb, xb, yb)
            run(xb, yb, xb, ya)
          }
          if (dk === DecorKind.Tree) stats.trees++
          else if (dk === DecorKind.Menorah) stats.menorahs++
          rooms.add(
            [
              wv(sc - dir * half, gy),
              wv(sc + dir * half, gy),
              wv(sc + dir * half, gy + gh),
              wv(sc - dir * half, gy + gh),
            ],
            [dir * t[0], 0, -dir * t[1]],
            [n[0], 0, -n[1]],
            gw,
            gh,
            dk,
            setback,
            x,
            hash01(seg, salt, 59) * 100,
          )
        }
      }
      const wall = col(pal[Math.floor(hash01(seg, along, side) * pal.length)], 0.78)
      plain.quad(at(s0, d0, H), at(s1, d0, H), at(s1, d0 + depth, H), at(s0, d0 + depth, H), col('#1d1c1b'))
      plain.quad(at(s0, d0 + depth, 0), at(s0, d0, 0), at(s0, d0, H), at(s0, d0 + depth, H), wallAO(wall, 0, H, H))
      plain.quad(at(s1, d0, 0), at(s1, d0 + depth, 0), at(s1, d0 + depth, H), at(s1, d0, H), wallAO(wall, 0, H, H))
      if (kind === 'shop') {
        const us = w / 6
        const open = hash01(seg, along, 71) < this.openShare
        ;(open ? store : storeClosed).quad(
          at(flip ? s1 : s0, d0, 0),
          at(flip ? s0 : s1, d0, 0),
          at(flip ? s0 : s1, d0, 3.6),
          at(flip ? s1 : s0, d0, 3.6),
          col('#ffffff'),
          [
            [0, 0],
            [us, 0],
            [us, 1],
            [0, 1],
          ],
        )
      } else
        plain.quad(
          at(s0, d0 - 0.01, 0),
          at(s1, d0 - 0.01, 0),
          at(s1, d0 - 0.01, v0),
          at(s0, d0 - 0.01, v0),
          wallAO(wall, 0, v0, H),
        )
      if (row || kind === 'shop') {
        // Cornice over a band of brackets, the line that makes a Park Slope block.
        box(plain, p, t, n, [s0 - 0.05, s1 + 0.05], [d0 - 0.5, d0], [H - 0.55, H], col('#1f1d1b'), {
          back: true,
          bottom: false,
        })
        box(plain, p, t, n, [s0, s1], [d0 - 0.25, d0], [H - 0.95, H - 0.55], col('#2b2826'), {
          back: true,
          bottom: false,
        })
      } else {
        // Parapet coping on apartment blocks.
        box(plain, p, t, n, [s0, s1], [d0 - 0.12, d0 + 0.2], [H, H + 0.35], col('#2b2a28'), {
          back: true,
          bottom: false,
        })
      }
      if (row && w > 4) {
        // Stoop: steps up to the parlor-floor door at one side of the house, between two solid stone cheek walls
        // that match the facade, the way a brownstone's are built.
        const hw = this.halfW[seg]
        const a = s1 - 0.35 - 1.7
        const b = s1 - 0.35
        // The areaway: a paved front yard between the sidewalk and the house, behind a low stone edge.
        const yard0 = hw + SIDEWALK_M
        street.quad(
          at(s0, yard0, CURB_H + 0.005),
          at(s1, yard0, CURB_H + 0.005),
          at(s1, d0, CURB_H + 0.005),
          at(s0, d0, CURB_H + 0.005),
          col('#3b3a37'),
        )
        box(plain, p, t, n, [s0, a - 0.28], [yard0, yard0 + 0.2], [CURB_H, CURB_H + 0.25], shade(tint, 0.7), {
          back: true,
          bottom: true,
        })
        const steps = Math.round((ground - CURB_H) / 0.18)
        // String lights on some stoops: the season's color, or blue and white during Hanukkah.
        const roll = hash01(seg, along, 13)
        const lights =
          this.decor.hanukkahNight && roll < tune.hanukkahRailShare
            ? blueBulbs
            : this.decor.holiday &&
                BULB_COLOR[this.decor.holiday] &&
                roll < (this.decor.hanukkahNight ? tune.hanukkahRailShare : 0) + tune.railLightsShare
              ? bulbs
              : null
        if (lights) stats.rails++
        const dLand = d0 - 0.9
        const dFoot = Math.max(hw + SIDEWALK_M - 0.2, dLand - steps * 0.27)
        const stone = shade(tint, 0.92)
        stoop.quad(at(a, dFoot, CURB_H), at(b, dFoot, CURB_H), at(b, dLand, ground), at(a, dLand, ground), stone, [
          [STOOP_U0, 0],
          [1, 0],
          [1, steps],
          [STOOP_U0, steps],
        ])
        stoop.quad(at(a, dLand, ground), at(b, dLand, ground), at(b, d0, ground), at(a, d0, ground), stone)
        // Cheek walls: a sloped coping that rises with the steps and levels off at the landing.
        const top = (d: number) =>
          d >= dLand ? ground + 0.85 : CURB_H + 0.95 + ((d - dFoot) / (dLand - dFoot)) * (ground - CURB_H - 0.1)
        for (const [o, i] of [
          [a - 0.28, a],
          [b, b + 0.28],
        ]) {
          const f = dFoot - 0.1
          const cheek = shade(tint, 0.8)
          stoop.quad(at(o, f, 0), at(o, d0, 0), at(o, d0, top(d0)), at(o, f, top(f)), wallAO(cheek, 0, 1.5, 3))
          stoop.quad(at(i, d0, 0), at(i, f, 0), at(i, f, top(f)), at(i, d0, top(d0)), wallAO(cheek, 0, 1.5, 3))
          stoop.quad(at(o, f, top(f)), at(o, dLand, top(dLand)), at(i, dLand, top(dLand)), at(i, f, top(f)), stone)
          stoop.quad(at(o, dLand, top(dLand)), at(o, d0, top(d0)), at(i, d0, top(d0)), at(i, dLand, top(dLand)), stone)
          stoop.quad(at(o, f, 0), at(i, f, 0), at(i, f, top(f)), at(o, f, top(f)), wallAO(cheek, 0, 1.5, 3))
          // String lights laid along the coping on some stoops.
          if (lights) {
            const m = (o + i) / 2
            const lift = 0.04
            const slope = Math.hypot(dLand - f, top(dLand) - top(f))
            lights.quad(
              at(m - 0.09, f, top(f) + lift),
              at(m + 0.09, f, top(f) + lift),
              at(m + 0.09, dLand, top(dLand) + lift),
              at(m - 0.09, dLand, top(dLand) + lift),
              WHITE,
              [
                [0, 0],
                [1, 0],
                [1, slope / 0.28],
                [0, slope / 0.28],
              ],
            )
            lights.quad(
              at(m - 0.09, dLand, top(dLand) + lift),
              at(m + 0.09, dLand, top(dLand) + lift),
              at(m + 0.09, d0, top(d0) + lift),
              at(m - 0.09, d0, top(d0) + lift),
              WHITE,
              [
                [0, 0],
                [1, 0],
                [1, (d0 - dLand) / 0.28],
                [0, (d0 - dLand) / 0.28],
              ],
            )
            // Their glow on the stone: a soft pool every other bulb, wider than the string.
            porch.quad(
              at(m - 0.3, f, top(f) + 0.02),
              at(m + 0.3, f, top(f) + 0.02),
              at(m + 0.3, dLand, top(dLand) + 0.02),
              at(m - 0.3, dLand, top(dLand) + 0.02),
              GLOW_DIM,
              [
                [0, 0],
                [1, 0],
                [1, slope / 0.56],
                [0, slope / 0.56],
              ],
            )
          }
        }
        // The front door with a stone hood over it.
        plain.quad(
          at(a + 0.25, d0 - 0.02, ground),
          at(b - 0.25, d0 - 0.02, ground),
          at(b - 0.25, d0 - 0.02, ground + 2.5),
          at(a + 0.25, d0 - 0.02, ground + 2.5),
          col('#241c17'),
        )
        box(plain, p, t, n, [a - 0.05, b + 0.05], [d0 - 0.3, d0], [ground + 2.5, ground + 2.8], shade(tint, 0.6), {
          back: true,
          bottom: false,
        })
        // On the door: a wreath, or bunting over it for the Fourth.
        const dt = this.door
        if (dt && hash01(seg, along, 11) < tune.wreathShare) {
          stats.wreaths++
          const c = (a + b) / 2
          const y0 = dt.above ? ground + 2.85 : ground + 1.25
          doors.quad(
            at(c - dt.w / 2, d0 - 0.06, y0),
            at(c + dt.w / 2, d0 - 0.06, y0),
            at(c + dt.w / 2, d0 - 0.06, y0 + dt.h),
            at(c - dt.w / 2, d0 - 0.06, y0 + dt.h),
            WHITE,
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ],
          )
          // A porch light: warm on the door around the wreath, and a pool on the landing.
          const uv: [number, number][] = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ]
          // String lights around the door frame, the season's color: the brightest thing on the block from the car.
          if (this.decor.holiday && BULB_COLOR[this.decor.holiday] && hash01(seg, along, 19) < tune.doorLightsShare) {
            const z = d0 - 0.06
            const top = ground + 2.55
            const warm = [col(BULB_COLOR[this.decor.holiday]!)]
            const run = (s0: number, h0: number, s1: number, h1: number) =>
              strand(at(s0, z, h0), at(s1, z, h1), 0.15, warm)
            run(a + 0.15, ground + 0.1, a + 0.15, top)
            run(a + 0.15, top, b - 0.15, top)
            run(b - 0.15, top, b - 0.15, ground + 0.1)
          }
          porch.quad(
            at(c - 1.1, d0 - 0.04, ground + 0.6),
            at(c + 1.1, d0 - 0.04, ground + 0.6),
            at(c + 1.1, d0 - 0.04, ground + 2.9),
            at(c - 1.1, d0 - 0.04, ground + 2.9),
            WHITE,
            uv,
          )
          porch.quad(
            at(c - 1.2, d0 - 1.4, ground + 0.02),
            at(c + 1.2, d0 - 1.4, ground + 0.02),
            at(c + 1.2, d0 + 0.1, ground + 0.02),
            at(c - 1.2, d0 + 0.1, ground + 0.02),
            GLOW_DIM,
            uv,
          )
        }
        // Pumpkins up the steps on some stoops for Halloween.
        if (this.decor.holiday === 'halloween' && hash01(seg, along, 17) < tune.pumpkinShare) {
          const rise = (ground - CURB_H) / steps
          for (const k of [1, 3, 5]) {
            if (k >= steps) break
            const d = dFoot + ((k + 0.5) / steps) * (dLand - dFoot)
            const y = CURB_H + (k + 1) * rise
            const s = (k % 4 === 1 ? a + 0.3 : b - 0.3) + (hash01(seg, along, k) - 0.5) * 0.1
            const sz = 0.16 + hash01(seg, k, along) * 0.06
            box(plain, p, t, n, [s - sz, s + sz], [d - sz, d + sz], [y, y + sz * 1.5], col('#c9601a'), {
              back: false,
              bottom: false,
            })
            box(
              plain,
              p,
              t,
              n,
              [s - 0.03, s + 0.03],
              [d - 0.03, d + 0.03],
              [y + sz * 1.5, y + sz * 1.5 + 0.08],
              col('#3a4a22'),
              { back: false, bottom: false },
            )
          }
        }
      }
    }

    const group = new THREE.Group()
    group.name = c.key
    const add = (m: Mesher, mat: THREE.Material, order = 0) => {
      if (m.empty) return
      const mesh = new THREE.Mesh(m.build(), mat)
      mesh.renderOrder = order
      group.add(mesh)
    }
    add(plain, this.mats.plain)
    add(facade, this.mats.facade)
    add(store, this.mats.store)
    add(storeClosed, this.mats.storeClosed)
    add(stoop, this.mats.stoop)
    add(doors, this.mats.door)
    if (!rooms.empty) group.add(new THREE.Mesh(rooms.build(), this.mats.rooms))
    add(porch, this.mats.porch, 3)
    add(bulbs, this.mats.bulbs, 3)
    add(blueBulbs, this.mats.blueBulbs, 3)
    if (bulbPos.length) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(bulbPos, 3))
      g.setAttribute('color', new THREE.Float32BufferAttribute(bulbCol, 3))
      const pts = new THREE.Points(g, this.mats.colorBulbs)
      pts.renderOrder = 3
      group.add(pts)
    }
    add(street, this.mats.street)
    add(info, this.mats.info)
    add(overlay, this.mats.overlay, 1)

    if (c.hydrants.length) {
      const inst = new THREE.InstancedMesh(this.hydrantGeo, this.hydrantMat, c.hydrants.length)
      const m4 = new THREE.Matrix4()
      c.hydrants.forEach((hi, k) => {
        const [seg, side, along] = this.scene.hydrants[hi]
        const line = this.lines[seg]
        const { p, t } = line.at(along * this.scale(seg))
        const off = (this.halfW[seg] + 0.6) * (side === 0 ? 1 : -1)
        const n = leftOf(t)
        m4.makeTranslation(p[0] + n[0] * off, CURB_H, -(p[1] + n[1] * off))
        inst.setMatrixAt(k, m4)
      })
      inst.computeBoundingSphere()
      group.add(inst)
    }
    return group
  }
}
