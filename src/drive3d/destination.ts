import * as THREE from 'three'
import { tune } from './tuning.ts'
import type { XY } from './geom.ts'
import { BAY_M, FACADE_BAYS, FACADE_FLOORS, FLOOR_M, facadeTextures } from './textures.ts'
import type { World } from './world.ts'

/** Lucide's "house", drawn on a 24-unit grid. */
const HOUSE = [
  'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8',
  'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
]
/** Lucide's "map-pin" inner dot and outline, for a destination that isn't home. */
const PIN = [
  'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0',
  'M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
]

/** A round black marker with a white ring and icon, and a pointer underneath, like the app's home marker. */
function markerTexture(icon: string[]): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 320
  const g = c.getContext('2d')!
  // Pointer, then the disc: black with a white ring, like the app's map marker.
  g.fillStyle = '#fff'
  g.beginPath()
  g.moveTo(96, 214)
  g.lineTo(128, 310)
  g.lineTo(160, 214)
  g.fill()
  g.beginPath()
  g.arc(128, 124, 116, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#000'
  g.beginPath()
  g.arc(128, 124, 98, 0, Math.PI * 2)
  g.fill()
  g.save()
  g.translate(128 - 60, 124 - 60)
  g.scale(5, 5)
  g.strokeStyle = '#fff'
  g.lineWidth = 2.2
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const d of icon) g.stroke(new Path2D(d))
  g.restore()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** A flat white bullet with a black icon, for the sidewalk: the app's map marker, laid on the ground. */
function padTexture(icon: string[]): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(128, 128, 120, 0, Math.PI * 2)
  g.fill()
  g.save()
  g.translate(128 - 66, 128 - 66)
  g.scale(5.5, 5.5)
  g.strokeStyle = '#000'
  g.lineWidth = 2.3
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const d of icon) g.stroke(new Path2D(d))
  g.restore()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** A thin ring, for the pulses spreading from the pad. */
function ringTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.strokeStyle = '#fff'
  g.lineWidth = 10
  g.beginPath()
  g.arc(128, 128, 118, 0, Math.PI * 2)
  g.stroke()
  return new THREE.CanvasTexture(c)
}

/** A soft warm pool, for light from the windows and the door onto the sidewalk. */
function poolTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,200,130,0.55)')
  r.addColorStop(1, 'rgba(255,200,130,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}

const RINGS = 3
const PULSE_S = 2.4

/**
 * Your home (or the place you're parking near). The building itself is the highlight: every window lit, brighter as
 * you get close. A white home bullet lies on the sidewalk at its door, pulsing, with a hairline up to a marker that
 * floats over the street wall so you can spot it from down the block.
 */
export class Destination {
  readonly group = new THREE.Group()
  /** Middle of the building's front, where the HUD measures from. */
  readonly front: XY
  readonly label: string
  private marker: THREE.Sprite
  private markerY: number
  private glass: THREE.MeshLambertMaterial
  private pool: THREE.MeshBasicMaterial
  private rings: THREE.Mesh[] = []
  private night = 1
  private near = 0

  constructor(world: World, lot: number, label: 'Home' | 'Destination') {
    this.label = label
    const f = world.lotFrame(lot)!
    const { p, t, n, d0, w, H, kind, ground } = f
    const sgn = f.side === 0 ? 1 : -1
    this.front = [p[0] + n[0] * d0, p[1] + n[1] * d0]
    const at = (s: number, d: number, h: number) =>
      new THREE.Vector3(p[0] + t[0] * s + n[0] * d, h, -(p[1] + t[1] * s + n[1] * d))

    // The facade again, just in front of the city's copy, about half its windows lit: someone's home, not a beacon.
    const lit = facadeTextures(tune.homeLitShare)
    this.glass = new THREE.MeshLambertMaterial({
      map: lit.map,
      emissiveMap: lit.emissive,
      emissive: '#ffffff',
      color: new THREE.Color(...world.tintOf(lot)),
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    const v0 = kind === 'shop' ? 3.6 : ground
    const u1 = w / (BAY_M * FACADE_BAYS)
    const v1 = (H - v0) / (FLOOR_M * FACADE_FLOORS)
    const [sa, sb] = sgn === 1 ? [w / 2, -w / 2] : [-w / 2, w / 2]
    const quad = new THREE.BufferGeometry().setFromPoints([
      at(sa, d0 - 0.02, v0),
      at(sb, d0 - 0.02, v0),
      at(sb, d0 - 0.02, H),
      at(sa, d0 - 0.02, H),
    ])
    quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, u1, 0, u1, v1, 0, v1], 2))
    quad.setIndex([0, 1, 2, 0, 2, 3])
    quad.computeVertexNormals()
    this.group.add(new THREE.Mesh(quad, this.glass))

    // On the sidewalk at the door: light from the house, the bullet, and the rings pulsing out of it.
    const flat = (
      size: number,
      map: THREE.Texture,
      opacity: number,
      y: number,
      at0: THREE.Vector3,
      additive = false,
    ) => {
      const mat = new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      })
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat)
      m.position.copy(at0).setY(y)
      m.renderOrder = 5
      this.group.add(m)
      return m
    }
    const hw = d0 - (kind === 'row' ? 2.9 : 0.15) // the yard's front edge: the back of the sidewalk
    const padAt = at(0, hw - 1.9, 0)
    this.pool = flat(Math.max(7, w * 1.1), poolTexture(), 1, 0.16, at(0, hw - 1, 0), true)
      .material as THREE.MeshBasicMaterial
    const ring = ringTexture()
    for (let i = 0; i < RINGS; i++) this.rings.push(flat(1, ring, 0, 0.17 + i * 0.001, padAt))
    flat(2.1, padTexture(label === 'Home' ? HOUSE : PIN), 1, 0.18, padAt)

    // The marker over the sidewalk, just above a row house's cornice (lower on taller buildings) so the chase
    // camera still sees it under the HUD, joined to the pad by a hairline.
    this.markerY = Math.min(H + 2.2, 7.5)
    const stem = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([padAt.clone().setY(0.2), padAt.clone().setY(this.markerY - 1.2)]),
      new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, toneMapped: false }),
    )
    this.group.add(stem)
    this.marker = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: markerTexture(label === 'Home' ? HOUSE : PIN),
        depthTest: false,
        transparent: true,
        toneMapped: false,
      }),
    )
    this.marker.position.copy(padAt).setY(this.markerY)
    this.marker.renderOrder = 10
    this.group.add(this.marker)
  }

  /** 1 at night, 0 by day: the lit windows and the light pool matter more in the dark. */
  setNight(k: number) {
    this.night = k
  }

  /**
   * Animate: the rings pulse out (faster and brighter in the last stretch), the windows brighten as you close in,
   * and the marker keeps a readable size from far off. `ahead` is meters until you're beside it.
   */
  frame(time: number, camera: THREE.Camera, ahead: number) {
    const target = ahead > -15 && ahead < 60 ? 1 - Math.max(0, ahead) / 60 : 0
    this.near += (target - this.near) * 0.08
    this.glass.emissiveIntensity = (0.35 + 0.65 * this.near) * (0.35 + 0.65 * this.night)
    this.pool.opacity = (0.3 + 0.7 * this.near) * (0.25 + 0.75 * this.night)
    const period = PULSE_S - this.near * 1.0
    for (let i = 0; i < RINGS; i++) {
      const ph = (time / period + i / RINGS) % 1
      const r = this.rings[i]
      const size = 2.1 + ph * (4 + this.near * 3)
      r.scale.set(size, 1, size)
      ;(r.material as THREE.MeshBasicMaterial).opacity = (1 - ph) * (0.35 + 0.45 * this.near)
    }
    this.marker.position.y = this.markerY + Math.sin(time * 2.2) * 0.25
    const d = camera.position.distanceTo(this.marker.position)
    const k = Math.max(0.8, d / 50) * (1 + this.near * 0.15)
    this.marker.scale.set(2.4 * k, 3 * k, 1)
  }

  /**
   * Where the destination is from the car: distance, which side, how far ahead, and whether it fronts the street
   * you're on (not a house around the corner that happens to project close along your heading).
   */
  from(car: XY, heading: XY): { dist: number; side: 'left' | 'right'; ahead: number; onStreet: boolean } {
    const v: XY = [this.front[0] - car[0], this.front[1] - car[1]]
    const ahead = v[0] * heading[0] + v[1] * heading[1]
    const cross = heading[0] * v[1] - heading[1] * v[0]
    return { dist: Math.hypot(v[0], v[1]), side: cross > 0 ? 'left' : 'right', ahead, onStreet: Math.abs(cross) < 22 }
  }
}
