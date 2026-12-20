import * as THREE from 'three'
import { tune } from './tuning.ts'
import type { DrivenBlock, Route } from '../engine/router.ts'
import type { DriveStep } from '../engine/steps.ts'
import { pieceAt, type CurbPiece } from './curbs.ts'
import { Line, leftOf, toXY, type XY } from './geom.ts'
import { CHEVRON_M, labelTexture, routeTexture, type IconName } from './textures.ts'
import { STATE_COLOR, type World } from './world.ts'
import { BRAND } from '../ui/colors.ts'

/** Lane offset to the right of the centerline on a two-way street. */
const TWO_WAY_LANE_M = 2.6
/** Labels show for features this far ahead of the car. */
/** Callouts show from this far ahead (the far end comes from the tuning). */
const LABEL_AHEAD = [6] as const
/** Gap kept between a label and the side of the screen, as a share of half the screen's width. */
const LABEL_EDGE = 0.03
const right = new THREE.Vector3()
const ndc = new THREE.Vector3()
const ndcEdge = new THREE.Vector3()

type LabelSpec = { m: number; xy: XY; h: number; text: string; bullet: string; icon: IconName; sprite?: THREE.Sprite }

/** One curb beside the car right now, for the HUD. */
export type CurbNow = { faceId: string | null; piece: CurbPiece | null; next: { piece: CurbPiece; inM: number } | null }

/** Where the car is on its block, and what's on each curb. */
export type Here = { block: DrivenBlock | null; left: CurbNow; right: CurbNow; street: string }

/** A side profile (forward along x, front positive), extruded across the car's width and centered on it. */
function profile(points: [number, number][], width: number, bevel: number, curve = 8): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  points.forEach(([f, y], i) => (i ? shape.lineTo(f, y) : shape.moveTo(f, y)))
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 4,
    curveSegments: curve,
  })
  // Forward to -z (the way the car faces), extrusion to x, centered across the width.
  geo.rotateY(Math.PI / 2)
  geo.translate(-(width - bevel * 2) / 2, 0, 0)
  geo.computeVertexNormals()
  return geo
}

export function carModel(): THREE.Group {
  const g = new THREE.Group()
  // Gloss black with a cool specular, so its curves catch the street light against dark asphalt.
  const paint = new THREE.MeshPhongMaterial({ color: '#1b1e24', specular: '#dfe5ee', shininess: 70 })
  const trim = new THREE.MeshPhongMaterial({ color: '#07080a', specular: '#30343a', shininess: 30 })
  // Glass picks up a little sky, so the cabin reads as a separate volume from behind.
  const glass = new THREE.MeshPhongMaterial({
    color: '#3a4656',
    emissive: '#121923',
    specular: '#ffffff',
    shininess: 140,
  })
  const tire = new THREE.MeshLambertMaterial({ color: '#0c0c0d' })
  const rim = new THREE.MeshPhongMaterial({ color: '#7b828c', specular: '#ffffff', shininess: 90 })
  const head = new THREE.MeshBasicMaterial({ color: '#fff3d6', toneMapped: false })
  const tail = new THREE.MeshBasicMaterial({ color: '#ff2a1f', toneMapped: false })

  // Body to the beltline: low nose, long hood, short tail, with a sill line.
  const body = new THREE.Mesh(
    profile(
      [
        [-2.28, 0.34],
        [-2.34, 0.6],
        [-2.26, 0.9],
        [-1.6, 0.98],
        [-1.2, 1.0],
        [1.0, 0.98],
        [1.95, 0.86],
        [2.3, 0.7],
        [2.34, 0.44],
        [2.24, 0.34],
      ],
      1.84,
      0.1,
    ),
    paint,
  )
  // A glass greenhouse, narrower than the body and raked front and back; the roof sits on top.
  const cabin = new THREE.Mesh(
    profile(
      [
        [-1.55, 0.96],
        [-0.95, 1.38],
        [0.25, 1.4],
        [1.08, 0.96],
      ],
      1.56,
      0.05,
    ),
    glass,
  )
  const roof = new THREE.Mesh(
    profile(
      [
        [-0.98, 1.37],
        [-0.82, 1.45],
        [0.12, 1.46],
        [0.3, 1.38],
      ],
      1.5,
      0.04,
    ),
    paint,
  )
  // Dark sills and bumpers ground it, and a thin mirror each side.
  const sill = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.14, 4.2), trim)
  sill.position.y = 0.36
  g.add(body, cabin, roof, sill)
  for (const x of [-0.95, 0.95]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.16), paint)
    mirror.position.set(x, 1.02, -0.95)
    g.add(mirror)
  }

  // Wheels: tire, a recessed rim, and a hub, set half into the arches.
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 28).rotateZ(Math.PI / 2)
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.02, 24).rotateZ(Math.PI / 2)
  for (const [x, z] of [
    [-0.84, -1.42],
    [0.84, -1.42],
    [-0.84, 1.42],
    [0.84, 1.42],
  ]) {
    const t = new THREE.Mesh(tireGeo, tire)
    t.position.set(x, 0.36, z)
    const r = new THREE.Mesh(rimGeo, rim)
    r.position.set(x + Math.sign(x) * 0.125, 0.36, z)
    g.add(t, r)
  }

  // Lights: slim LED strips up front, a full-width bar at the back, each with a soft halo.
  const halo = (color: string) => {
    const c = document.createElement('canvas')
    // Round, fading to nothing at every edge; the plane's shape stretches it into a flat ellipse.
    c.width = c.height = 128
    const x = c.getContext('2d')!
    const r = x.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, color)
    r.addColorStop(1, 'rgba(0,0,0,0)')
    x.fillStyle = r
    x.fillRect(0, 0, 128, 128)
    return new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
  }
  for (const x of [-0.6, 0.6]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.04), head)
    h.position.set(x, 0.76, -2.43)
    g.add(h)
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.07, 0.04), tail)
  bar.position.set(0, 0.86, 2.39)
  // Corners wrap down the sides of the tail, like a modern light signature.
  for (const x of [-0.8, 0.8]) {
    const corner = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.04), tail)
    corner.position.set(x, 0.8, 2.39)
    g.add(corner)
  }
  const barGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.55), halo('rgba(255,45,30,0.55)'))
  barGlow.position.set(0, 0.86, 2.44)
  g.add(bar, barGlow)

  // Contact shadow, then a pool of light around the car and the headlights' throw ahead, so a black car still
  // separates from dark asphalt.
  const blob = (inner: string, outer: string) => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const x = c.getContext('2d')!
    const r = x.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, inner)
    r.addColorStop(1, outer)
    x.fillStyle = r
    x.fillRect(0, 0, 128, 128)
    return new THREE.CanvasTexture(c)
  }
  const flat = (w: number, l: number, map: THREE.Texture, z: number, y: number, additive = false) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    )
    m.position.set(0, y, z)
    m.renderOrder = 3
    if (additive) m.name = 'glow'
    return m
  }
  g.add(flat(7, 9, blob('rgba(140,160,190,0.22)', 'rgba(140,160,190,0)'), 0, 0.05, true))
  g.add(flat(2.6, 5.4, blob('rgba(0,0,0,0.7)', 'rgba(0,0,0,0)'), 0, 0.06))
  g.add(flat(6, 16, blob('rgba(255,236,200,0.26)', 'rgba(255,236,200,0)'), -9.5, 0.07, true))
  return g
}

/** The route in 3D: the path ahead on the road, the car, labels, and the chase camera. */
export class Drive {
  readonly line: Line
  readonly car = carModel()
  readonly group = new THREE.Group()
  private path: DrivenBlock[]
  private labels: LabelSpec[] = []
  private ribbon: THREE.Mesh
  private ribbonStep = 2
  private yaw = 0
  private camPos = new THREE.Vector3()
  private camLook = new THREE.Vector3()
  private primed = false

  private world: World

  constructor(world: World, route: Route, steps: DriveStep[]) {
    this.world = world
    this.line = new Line(route.polyline.map(toXY))
    this.path = route.path ?? []
    this.group.add(this.car)
    this.ribbon = this.buildRibbon()
    this.group.add(this.ribbon)
    this.buildLabels(steps)
  }

  /** Lateral offset (left positive) of the driving line at m, eased across block changes. */
  private laneAt(m: number): number {
    const at = (x: number) => {
      const b = this.blockAt(x)
      if (!b) return 0
      const sg = this.world.ds.segments[b.seg]
      return sg.oneway === 0 ? -Math.min(TWO_WAY_LANE_M, this.world.halfW[b.seg] / 2) : 0
    }
    return (at(m - 8) + at(m) * 2 + at(m + 8)) / 4
  }

  blockAt(m: number): DrivenBlock | null {
    const p = this.path
    if (!p.length) return null
    let lo = 0
    let hi = p.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (p[mid].startM <= m) lo = mid
      else hi = mid - 1
    }
    return p[lo]
  }

  /** Point on the driving line, with corners rounded by averaging around m. */
  pose(m: number): { p: XY; t: XY } {
    const offs = [-5, -2.5, 0, 2.5, 5]
    let x = 0
    let y = 0
    for (const o of offs) {
      const { p, t } = this.line.at(m + o)
      const lane = this.laneAt(m + o)
      const n = leftOf(t)
      x += p[0] + n[0] * lane
      y += p[1] + n[1] * lane
    }
    const a = this.line.at(m - 3).p
    const b = this.line.at(m + 3).p
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return { p: [x / offs.length, y / offs.length], t: [(b[0] - a[0]) / d, (b[1] - a[1]) / d] }
  }

  /** How sharply the route bends just ahead, 0 (straight) to 1 (a U-turn), for slowing into turns. */
  bendAhead(m: number): number {
    const a = this.line.at(m).t
    const b = this.line.at(m + 14).t
    return (1 - (a[0] * b[0] + a[1] * b[1])) / 2
  }

  private buildRibbon(): THREE.Mesh {
    const n = Math.max(2, Math.ceil(this.line.length / this.ribbonStep) + 1)
    const pos = new Float32Array(n * 2 * 3)
    const uv = new Float32Array(n * 2 * 2)
    const w = 0.8
    for (let i = 0; i < n; i++) {
      const { p, t } = this.pose(i * this.ribbonStep)
      const nn = leftOf(t)
      pos.set([p[0] + nn[0] * w, 0.06, -(p[1] + nn[1] * w), p[0] - nn[0] * w, 0.06, -(p[1] - nn[1] * w)], i * 6)
      const v = (i * this.ribbonStep) / CHEVRON_M
      uv.set([0, v, 1, v], i * 4)
    }
    const idx: number[] = []
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setIndex(idx)
    g.computeBoundingSphere()
    // --signal, the brand yellow, exact: not tone mapped or fogged.
    const mat = new THREE.MeshBasicMaterial({
      map: routeTexture(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    })
    const mesh = new THREE.Mesh(g, mat)
    mesh.renderOrder = 2
    mesh.frustumCulled = false
    return mesh
  }

  /** Callouts along the route: hydrants and no-parking stretches on the curbs you're checking, and each stop. */
  private buildLabels(steps: DriveStep[]) {
    const ds = this.world.ds
    const seen = new Set<string>()
    const add = (m: number, side: 1 | -1, h: number, text: string, bullet: string, icon: IconName) => {
      const b = this.blockAt(m)
      const { p, t } = this.line.at(m)
      const off = b ? (this.world.halfW[b.seg] - 1) * side : 4 * side
      const n = leftOf(t)
      this.labels.push({ m, xy: [p[0] + n[0] * off, p[1] + n[1] * off], h, text, bullet, icon })
    }
    for (const b of this.path) {
      const sg = ds.segments[b.seg]
      const len = sg.lengthM || 1
      const toRoute = (along: number) => b.startM + (b.dir === 1 ? along : len - along) * (b.m / len)
      const sides: ('right' | 'left')[] = sg.oneway === 1 ? ['right', 'left'] : ['right']
      for (const s of sides) {
        const letter = (s === 'right') === (b.dir === 1) ? 'R' : 'L'
        const id = `${b.seg}${letter}`
        if (seen.has(id)) continue
        seen.add(id)
        const sign = s === 'right' ? -1 : 1
        for (const h of this.world.idx.hydrants.get(id) ?? [])
          add(toRoute(h), sign, 2.4, 'Hydrant', STATE_COLOR.no, 'ban')
        for (const z of this.world.idx.zones.get(id) ?? []) {
          if (z.hi - z.lo < 6) continue
          const pc = pieceAt(this.world.curb(id), (z.lo + z.hi) / 2)
          if (pc?.state === 'no') add(toRoute((z.lo + z.hi) / 2), sign, 2.8, pc.label, STATE_COLOR.no, 'ban')
        }
      }
    }
    for (const st of steps) {
      const b = this.path[st.edge]
      if (!b) continue
      for (const s of st.sides) {
        const pieces = this.world.curb(s.faceId)
        const good = pieces.find((p) => p.state === 'good' || p.state === 'soon')
        // Yellow: where to look. The curb itself carries green or yellow for how long it's good.
        void good
        add(
          b.startM + Math.min(b.m * 0.35, 30),
          s.side === 'right' ? -1 : 1,
          3.6,
          `Check ${s.side} curb`,
          BRAND.yellow,
          s.side,
        )
      }
    }
    this.labels.sort((a, b) => a.m - b.m)
  }

  /** The car's light pools only show in the dark. */
  setNight(k: number) {
    this.car.traverse((o) => {
      if (o.name === 'glow') ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = k
    })
  }

  /** What's at each curb beside the car, and what comes next within 60 m. */
  here(m: number): Here {
    const b = this.blockAt(m)
    const none: CurbNow = { faceId: null, piece: null, next: null }
    if (!b) return { block: null, left: none, right: none, street: '' }
    const sg = this.world.ds.segments[b.seg]
    const len = sg.lengthM || 1
    const along = ((m - b.startM) / (b.m || 1)) * len
    const alongSeg = b.dir === 1 ? along : len - along
    const curb = (side: 'left' | 'right'): CurbNow => {
      const id = `${b.seg}${(side === 'right') === (b.dir === 1) ? 'R' : 'L'}`
      const pieces = this.world.curb(id)
      if (!pieces.length) return { faceId: null, piece: null, next: null }
      const piece = pieceAt(pieces, alongSeg)
      const ahead = pieces
        .filter((p) => (b.dir === 1 ? p.lo > alongSeg + 0.5 : p.hi < alongSeg - 0.5))
        .sort((x, y) => (b.dir === 1 ? x.lo - y.lo : y.hi - x.hi))
        .find((p) => p.state !== piece?.state || p.label !== piece?.label)
      const inM = ahead ? Math.abs((b.dir === 1 ? ahead.lo : ahead.hi) - alongSeg) : Infinity
      return { faceId: id, piece, next: ahead && inM < 60 ? { piece: ahead, inM } : null }
    }
    return { block: b, left: curb('left'), right: curb('right'), street: sg.name }
  }

  /** Place the car at m and ease the camera after it. `view` 0 = chase, 1 = high. */
  /**
   * `focus` turns the chase camera toward a point (home, as you arrive) by `weight` 0..1: it swings out to the far
   * side and looks across, so the building stays in frame as you pull up beside it.
   */
  frame(
    m: number,
    dt: number,
    camera: THREE.PerspectiveCamera,
    view: number,
    focus?: { at: XY; weight: number },
  ) {
    const { p, t } = this.pose(m)
    const targetYaw = Math.atan2(t[0], t[1])
    let dy = targetYaw - this.yaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    this.yaw = this.primed ? this.yaw + dy * (1 - Math.exp(-dt * 6)) : targetYaw
    this.car.position.set(p[0], 0, -p[1])
    this.car.rotation.y = -this.yaw
    const f: XY = [Math.sin(this.yaw), Math.cos(this.yaw)]
    // Chase: low and close behind, looking well ahead so the car sits low on a tall screen.
    const back = view ? 22 : tune.cameraBack
    const up = view ? 26 : tune.cameraHeight
    const ahead = view ? 10 : tune.cameraLookAhead
    const pos = new THREE.Vector3(p[0] - f[0] * back, up, -(p[1] - f[1] * back))
    const look = new THREE.Vector3(p[0] + f[0] * ahead, 0, -(p[1] + f[1] * ahead))
    const w = view || !focus ? 0 : focus.weight
    if (w > 0) {
      const v: XY = [focus!.at[0] - p[0], focus!.at[1] - p[1]]
      const side = Math.sign(f[0] * v[1] - f[1] * v[0]) || 1 // +1: focus on the left
      const left = leftOf(f)
      // A small move: slide a little away from the house and glance at it, keeping the street ahead in frame.
      pos.x -= left[0] * side * 1.4 * w
      pos.z += left[1] * side * 1.4 * w
      pos.y += 0.8 * w
      look.lerp(new THREE.Vector3(focus!.at[0], 3, -focus!.at[1]), 0.2 * w)
    }
    const k = this.primed ? 1 - Math.exp(-dt * 5) : 1
    this.camPos.lerp(pos, k)
    this.camLook.lerp(look, k)
    this.primed = true
    camera.position.copy(this.camPos)
    camera.lookAt(this.camLook)

    // Route ahead only: hide what's been driven.
    const from = Math.max(0, Math.floor((m - 2) / this.ribbonStep))
    const to = Math.floor((m + 450) / this.ribbonStep)
    this.ribbon.geometry.setDrawRange(from * 6, Math.max(0, to - from) * 6)
    // Chevrons drift forward a little faster than the car, so the route reads as a direction, not a stripe.
    const map = (this.ribbon.material as THREE.MeshBasicMaterial).map!
    map.offset.y = (map.offset.y - dt * 0.35) % 1

    camera.updateMatrixWorld()
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    for (const l of this.labels) {
      const d = l.m - m
      const show = d > LABEL_AHEAD[0] && d < tune.calloutRange
      if (show && !l.sprite) {
        const { tex, aspect } = labelTexture(l.text, l.bullet, l.icon, l.bullet === STATE_COLOR.no ? '#fff' : '#000')
        const s = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true, toneMapped: false, fog: false }),
        )
        const h = 1.1
        s.scale.set(h * aspect, h, 1)
        s.position.set(l.xy[0], l.h, -l.xy[1])
        s.renderOrder = 5
        l.sprite = s
        this.group.add(s)
      }
      if (l.sprite) {
        l.sprite.visible = show
        const mat = l.sprite.material
        mat.opacity = show ? Math.min(1, (d - LABEL_AHEAD[0]) / 8, (tune.calloutRange - d) / 30) : 0
        if (show) mat.opacity *= this.keepOnScreen(l, camera)
        if (!show && (d < -50 || d > tune.calloutRange + 200)) {
          this.group.remove(l.sprite)
          mat.map?.dispose()
          mat.dispose()
          l.sprite = undefined
        }
      }
    }
    return p
  }

  /**
   * Keeps a label inside the screen: one that would run off the side slides back in along the screen's horizontal, and
   * one whose spot is well off screen fades out. Returns how much to show it, 0 to 1.
   */
  private keepOnScreen(l: LabelSpec, camera: THREE.PerspectiveCamera): number {
    const s = l.sprite!
    s.position.set(l.xy[0], l.h, -l.xy[1])
    const half = s.scale.x / 2
    ndc.copy(s.position).project(camera)
    if (ndc.z > 1) return 1
    ndcEdge.copy(s.position).addScaledVector(right, half).project(camera)
    const halfNdc = Math.abs(ndcEdge.x - ndc.x)
    if (!halfNdc) return 1
    const lo = -1 + LABEL_EDGE + halfNdc
    const hi = 1 - LABEL_EDGE - halfNdc
    const shift = ndc.x < lo ? lo - ndc.x : ndc.x > hi ? hi - ndc.x : 0
    if (!shift) return 1
    s.position.addScaledVector(right, (shift / halfNdc) * half)
    // Slid in by up to its own width: fully shown; then it fades out, gone at twice its width.
    return Math.max(0, Math.min(1, 2 - Math.abs(shift) / halfNdc))
  }
}
