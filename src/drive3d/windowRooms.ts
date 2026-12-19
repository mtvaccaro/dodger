import * as THREE from 'three'
import { tune } from './tuning.ts'

/**
 * Decorated windows with real depth. Each one is a quad over the facade's glass whose shader traces a ray into a small
 * room behind it (back wall, side walls, floor, ceiling, a lamp) and into a decoration standing somewhere in that room:
 * a tree set back and off to one side, a menorah on the sill. As you drive past, the room and the tree shift with
 * perspective like a real window, with no extra geometry.
 */

export const DecorKind = { Tree: 0, Menorah: 1, Pumpkin: 2 } as const
export type DecorKind = (typeof DecorKind)[keyof typeof DecorKind]

/** Each decoration's real size in meters and its cell in the atlas (canvas pixels). */
const CELLS = [
  { w: 1.15, h: 1.95, px: [0, 0, 256, 434] },
  { w: 0.52, h: 0.42, px: [256, 0, 256, 207] },
  { w: 0.42, h: 0.32, px: [512, 0, 256, 195] },
] as const
const ATLAS_W = 768
const ATLAS_H = 434

/** Builds the window quads for one chunk. */
export class WindowRooms {
  pos: number[] = []
  uv: number[] = []
  t: number[] = []
  n: number[] = []
  size: number[] = []
  decor: number[] = []
  idx: number[] = []

  /**
   * corners: bottom-left, bottom-right, top-right, top-left as seen from the street (world coordinates). tangent runs
   * left to right along the glass, inward points into the building.
   */
  add(
    corners: [number, number, number][],
    tangent: [number, number, number],
    inward: [number, number, number],
    w: number,
    h: number,
    kind: DecorKind,
    setback: number,
    x: number,
    seed: number,
  ) {
    const base = this.pos.length / 3
    const uvs = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]
    corners.forEach((c, i) => {
      this.pos.push(...c)
      this.uv.push(...uvs[i])
      this.t.push(...tangent)
      this.n.push(...inward)
      this.size.push(w, h)
      this.decor.push(kind, setback, x, seed)
    })
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  get empty() {
    return this.idx.length === 0
  }

  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('aT', new THREE.Float32BufferAttribute(this.t, 3))
    g.setAttribute('aN', new THREE.Float32BufferAttribute(this.n, 3))
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.size, 2))
    g.setAttribute('aDecor', new THREE.Float32BufferAttribute(this.decor, 4))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    return g
  }
}

const vertex = /* glsl */ `
attribute vec3 aT;
attribute vec3 aN;
attribute vec2 aSize;
attribute vec4 aDecor;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vT;
varying vec3 vN;
varying vec2 vSize;
varying vec4 vDecor;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vT = normalize(mat3(modelMatrix) * aT);
  vN = normalize(mat3(modelMatrix) * aN);
  vSize = aSize;
  vDecor = aDecor;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const fragment = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uNight;
uniform float uDay;
uniform float uLampOff;
uniform vec4 uCell[3];
uniform vec2 uCellSize[3];
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vT;
varying vec3 vN;
varying vec2 vSize;
varying vec4 vDecor;
#include <fog_pars_fragment>

float hash(float n) { return fract(sin(n) * 43758.5453); }

void main() {
  float w = vSize.x;
  float h = vSize.y;
  int kind = int(vDecor.x + 0.5);
  float seed = vDecor.w;
  // Ray into the room, in the window's own frame: x along the glass, y up, z into the building, in meters.
  vec3 dw = normalize(vWorld - cameraPosition);
  vec3 d = vec3(dot(dw, vT), dw.y, max(dot(dw, vN), 0.02));
  vec3 p = vec3(vUv.x * w, vUv.y * h, 0.0);
  // The room: wider than the window, floor at the parlor floor below the sill, ceiling above the head.
  float D = 3.6 + hash(seed) * 1.5;
  float xl = -1.3, xr = w + 1.3, yf = -0.76, yc = h + 0.7;
  float tb = D / d.z;
  float tx = d.x > 0.0 ? (xr - p.x) / d.x : (xl - p.x) / min(d.x, -1e-4);
  float ty = d.y > 0.0 ? (yc - p.y) / d.y : (yf - p.y) / min(d.y, -1e-4);
  float t = min(tb, min(tx, ty));
  vec3 hit = p + d * t;
  // A lamp somewhere in the room lights the walls; surfaces fall off away from it.
  vec3 lamp = vec3(mix(-0.6, w + 0.6, hash(seed + 1.0)), h * 0.45, D * 0.55);
  // Some tree rooms have the lamps off at night: the tree is the only light.
  bool lampOn = kind != 0 || hash(seed + 6.0) >= uLampOff;
  // A tree room keeps its lamp low so the tree is the brightest thing in the window.
  float fall = lampOn ? (kind == 0 ? 0.3 : 1.0) / (1.0 + 0.18 * dot(hit - lamp, hit - lamp)) : 0.0;
  // Linear colors, matched to the facade's lit windows.
  vec3 wallTint = mix(vec3(0.36, 0.14, 0.04), vec3(0.30, 0.16, 0.07), hash(seed + 2.0));
  vec3 col;
  float amb = lampOn ? 1.0 : 0.25;
  if (t == tb) col = wallTint * (0.08 * amb + 0.5 * fall);
  else if (t == tx) col = wallTint * (0.05 * amb + 0.35 * fall);
  else if (d.y < 0.0) col = vec3(0.16, 0.07, 0.03) * (0.3 * amb + 0.9 * fall);
  else col = wallTint * 0.55 * (0.3 * amb + 0.7 * fall);
  vec2 dsz = uCellSize[kind];
  float sb = vDecor.y;
  // The decoration's light on the room around it (not on itself: added after, it washed the tree out to a glow).
  vec3 dc = vec3(vDecor.z, (kind == 0 ? yf + dsz.y * 0.5 : dsz.y * 0.5), sb);
  float near = 1.0 / (1.0 + 1.2 * dot(hit - dc, hit - dc));
  // The tree's own glow, colored by its lights, strongest in a dark room.
  col += (kind == 1 ? vec3(0.9, 0.45, 0.12) : kind == 2 ? vec3(0.9, 0.3, 0.05) : vec3(0.9, 0.55, 0.3)) * near * (lampOn ? 0.25 : 0.4);
  // The decoration, standing in the room at its setback.
  // True parallax would slide the decoration out of the window: the street sees windows at 10-25 degrees, where
  // something 0.6 m behind the glass shifts 1.5-3 m sideways, behind the wall. So it shifts as if seen from no
  // more than 0.4 of its depth: enough to read as standing back in the room, never so much that it vanishes.
  // Head-on views keep true parallax. The curtains use the same rule, or at an angle they sweep across the glass.
  vec2 slide = d.xy / max(d.z, 2.5 * length(d.xy));
  {
    vec3 q = vec3(p.xy + slide * sb, sb);
    float baseY = kind == 0 ? yf : -0.02;
    vec2 cu = vec2((q.x - vDecor.z) / dsz.x + 0.5, (q.y - baseY) / dsz.y);
    if (cu.x > 0.0 && cu.x < 1.0 && cu.y > 0.0 && cu.y < 1.0) {
      vec4 cell = uCell[kind];
      vec4 a = texture2D(uAtlas, vec2(cell.x + cu.x * cell.z, cell.y + cu.y * cell.w));
      // Bulbs and flames glow.
      float lum = max(a.r, max(a.g, a.b));
      // The tree's branches are lit by its own lights, so it reads as green even in a dark room.
      vec3 c = a.rgb * ((kind == 0 ? 5.0 : 1.0) + 6.0 * smoothstep(0.5, 0.95, lum));
      col = mix(col, c, a.a);
    }
  }
  // Curtains drawn to the sides in some windows, just inside the glass.
  if (hash(seed + 3.0) < 0.45) {
    vec2 c = p.xy + slide * 0.12;
    float cw = w * (0.12 + 0.12 * hash(seed + 4.0));
    if ((c.x < cw || c.x > w - cw) && c.y > -0.1) {
      float fold = 0.75 + 0.25 * sin(c.x * 40.0);
      col = mix(vec3(0.22, 0.04, 0.02), vec3(0.40, 0.26, 0.14), step(0.5, hash(seed + 5.0))) * fold * (0.5 + 0.6 * fall);
    }
  }
  // Interior light comes up with the dark.
  col *= mix(0.12, 1.0, uNight);
  // Glass: a cool sky sheen at grazing angles.
  float fres = pow(1.0 - d.z, 3.0);
  col = mix(col, vec3(0.22, 0.27, 0.34) * mix(1.0, 0.25, uNight), fres * 0.35);
  // Sash bars and the meeting rail.
  float bar = step(abs(p.x - w * 0.5), 0.03) + step(abs(p.y - h * 0.5), 0.035);
  col = mix(col, vec3(0.78, 0.76, 0.71) * uDay, clamp(bar, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function windowRoomMaterial(atlas: THREE.Texture): THREE.ShaderMaterial {
  const cells = CELLS.map(
    (c) =>
      new THREE.Vector4(c.px[0] / ATLAS_W, 1 - (c.px[1] + c.px[3]) / ATLAS_H, c.px[2] / ATLAS_W, c.px[3] / ATLAS_H),
  )
  const m = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uAtlas: { value: null },
        uNight: { value: 1 },
        uDay: { value: 1 },
        uLampOff: { value: tune.lampOffShare },
        uCell: { value: cells },
        uCellSize: { value: CELLS.map((c) => new THREE.Vector2(c.w, c.h)) },
      },
    ]),
  })
  // Set after the merge, which would otherwise clone the texture.
  m.uniforms.uAtlas.value = atlas
  return m
}

/** Real sizes, for placing decorations. */
export const decorSize = (k: DecorKind) => CELLS[k]

// ---- The atlas: a tree, a menorah, a jack-o'-lantern, each drawn to its cell on transparent.

function glow(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const halo = g.createRadialGradient(x, y, 0, x, y, r * 3)
  halo.addColorStop(0, color)
  halo.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = halo
  g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6)
  g.fillStyle = '#fffaf0'
  g.beginPath()
  g.arc(x, y, r * 0.55, 0, Math.PI * 2)
  g.fill()
}

export function decorAtlas(night: number): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = ATLAS_W
  c.height = ATLAS_H
  const g = c.getContext('2d')!
  let s = 7
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647

  // Tree: a stand with a skirt, a full cone in soft tiers, warm lights through it and a star.
  {
    const [x0, , W, H] = CELLS[0].px
    const cx = x0 + W / 2
    const top = 18
    const base = H - 34
    g.fillStyle = '#7a1e1a'
    g.beginPath()
    g.ellipse(cx, H - 14, W * 0.36, 12, 0, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#3a2412'
    g.fillRect(cx - 9, base - 6, 18, H - base - 8)
    for (let k = 0; k < 4; k++) {
      const t0 = top + k * (base - top) * 0.2
      const t1 = top + (base - top) * (0.34 + k * 0.22)
      const half = W * (0.16 + k * 0.1)
      const grad = g.createLinearGradient(cx - half, 0, cx + half, 0)
      grad.addColorStop(0, '#4f9a45')
      grad.addColorStop(0.5, '#2f7a2c')
      grad.addColorStop(1, '#1a4a18')
      g.fillStyle = grad
      g.beginPath()
      g.moveTo(cx, t0)
      g.lineTo(cx + half, t1)
      for (let j = 6; j >= -6; j--) g.lineTo(cx + (j / 6) * half, t1 - (j % 2 ? 0 : 7))
      g.closePath()
      g.fill()
    }
    const colors = [
      'rgba(255,205,120,0.9)',
      'rgba(255,205,120,0.9)',
      'rgba(255,90,60,0.85)',
      'rgba(90,170,255,0.85)',
      'rgba(255,240,200,0.9)',
    ]
    // Dense and big: at street distance the whole tree is a dozen pixels wide, and the lights are what read.
    for (let i = 0; i < 90; i++) {
      const tt = Math.sqrt(rnd())
      const y = top + 20 + tt * (base - top - 30)
      const half = W * 0.44 * tt
      glow(g, cx + (rnd() * 2 - 1) * half * 0.9, y, 8, colors[i % colors.length])
    }
    glow(g, cx, top + 4, 12, 'rgba(255,215,120,1)')
  }

  // Menorah: a gold stand with branches, eight candles and the raised shamash, lit for tonight.
  {
    const [x0, , W, H] = CELLS[1].px
    const cx = x0 + W / 2
    const base = H - 6
    const arm = H * 0.52
    const span = W * 0.84
    g.fillStyle = '#c99a3c'
    g.fillRect(cx - W * 0.16, base - 8, W * 0.32, 8)
    g.fillRect(cx - 4, arm, 8, base - arm)
    g.fillRect(cx - span / 2, arm, span, 6)
    for (let i = 0; i < 9; i++) {
      const sh = i === 4
      const x = cx - span / 2 + (i / 8) * span
      const top = sh ? H * 0.22 : H * 0.34
      g.fillStyle = '#c99a3c'
      g.fillRect(x - 5, arm - 6, 10, 8)
      g.fillStyle = '#f3ead6'
      g.fillRect(x - 3, top, 6, arm - top - 4)
      const slot = i < 4 ? i : i - 1
      if (sh || 8 - slot <= night) glow(g, x, top - 10, 7, 'rgba(255,180,70,1)')
    }
  }

  // Jack-o'-lantern.
  {
    const [x0, , W, H] = CELLS[2].px
    const cx = x0 + W / 2
    const cy = H * 0.58
    const r = H * 0.38
    const body = g.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r * 1.2)
    body.addColorStop(0, '#ffa040')
    body.addColorStop(1, '#a8420a')
    g.fillStyle = body
    g.beginPath()
    g.ellipse(cx, cy, r * 1.2, r, 0, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#3b5a1e'
    g.fillRect(cx - 5, cy - r - 14, 10, 16)
    g.fillStyle = '#ffe07a'
    for (const sx of [-1, 1]) {
      g.beginPath()
      g.moveTo(cx + sx * r * 0.55, cy - r * 0.45)
      g.lineTo(cx + sx * r * 0.2, cy - r * 0.05)
      g.lineTo(cx + sx * r * 0.85, cy - r * 0.05)
      g.closePath()
      g.fill()
    }
    g.beginPath()
    g.moveTo(cx - r * 0.7, cy + r * 0.2)
    g.lineTo(cx + r * 0.7, cy + r * 0.2)
    g.lineTo(cx, cy + r * 0.7)
    g.closePath()
    g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  // No mipmaps: from the street a window is a few pixels wide, the shader's UVs jump across the whole cell between
  // neighboring pixels, and the GPU would sample the smallest mip, where the tree has averaged into its transparent
  // surround and disappears. Sampling the full-size texture keeps it solid (and the bulbs sparkle a little).
  t.generateMipmaps = false
  t.minFilter = THREE.LinearFilter
  return t
}
