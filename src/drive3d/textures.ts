import * as THREE from 'three'
import { CANVAS_FONT } from '../ui/colors.ts'

/** Facade texture: BAYS window bays by FLOORS floors on a white wall, tinted per building by vertex color. */
export const FACADE_BAYS = 4
export const FACADE_FLOORS = 4
export const BAY_M = 2.3
export const FLOOR_M = 3.2

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}

function finish(c: HTMLCanvasElement, repeat = true) {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

/** Seeded random numbers, so the facade looks the same on every load. */
function seeded(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

/**
 * Facade textures: a mid-gray wall with stone lintels, sills and sash windows (tinted per building by vertex color),
 * and a matching emissive map where a few windows are lit, so the light stays warm whatever the brick.
 */
/** litRate: the share of windows with a light on (1 lights them all). */
export function facadeTextures(litRate = 0.22): { map: THREE.Texture; emissive: THREE.Texture } {
  const allLit = litRate >= 1
  const px = 128
  const w = FACADE_BAYS * px
  const h = Math.round(FACADE_FLOORS * px * (FLOOR_M / BAY_M))
  const fh = h / FACADE_FLOORS
  const [c, g] = canvas(w, h)
  const [ec, eg] = canvas(w, h)
  const rnd = seeded(11)
  g.fillStyle = '#b9b9b9'
  g.fillRect(0, 0, w, h)
  // Brick speckle and coursing, faint, so big walls aren't flat.
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)'
    g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 1)
  }
  g.fillStyle = 'rgba(0,0,0,0.05)'
  for (let y = 0; y < h; y += 5) g.fillRect(0, y, w, 1)
  eg.fillStyle = '#000'
  eg.fillRect(0, 0, w, h)
  for (let f = 0; f < FACADE_FLOORS; f++) {
    // String course between floors.
    g.fillStyle = 'rgba(255,255,255,0.35)'
    g.fillRect(0, f * fh, w, 2)
    g.fillStyle = 'rgba(0,0,0,0.18)'
    g.fillRect(0, f * fh + 2, w, 1)
    for (let b = 0; b < FACADE_BAYS; b++) {
      const x = Math.round(b * px + px * 0.27)
      const y = Math.round(f * fh + fh * 0.22)
      const ww = Math.round(px * 0.46)
      const wh = Math.round(fh * 0.56)
      // Lintel with its shadow, then the sill.
      g.fillStyle = '#ffffff'
      g.fillRect(x - 6, y - 10, ww + 12, 8)
      g.fillStyle = 'rgba(0,0,0,0.25)'
      g.fillRect(x - 6, y - 2, ww + 12, 2)
      g.fillStyle = '#f2f2f2'
      g.fillRect(x - 5, y + wh, ww + 10, 5)
      g.fillStyle = 'rgba(0,0,0,0.3)'
      g.fillRect(x - 5, y + wh + 5, ww + 10, 3)
      // Reveal, frame, glass.
      g.fillStyle = 'rgba(0,0,0,0.45)'
      g.fillRect(x - 2, y - 2, ww + 4, wh + 4)
      g.fillStyle = '#e6e3dc'
      g.fillRect(x, y, ww, wh)
      const gx = x + 3
      const gy = y + 3
      const gw = ww - 6
      const gh = wh - 6
      g.fillStyle = '#0e1319'
      g.fillRect(gx, gy, gw, gh)
      const sheen = g.createLinearGradient(gx, gy, gx + gw, gy + gh)
      sheen.addColorStop(0, 'rgba(150,175,205,0.28)')
      sheen.addColorStop(0.5, 'rgba(150,175,205,0.06)')
      sheen.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = sheen
      g.fillRect(gx, gy, gw, gh)
      const lit = rnd() < litRate
      if (lit) {
        // Warm light spilling onto the brick around the window, under everything else.
        eg.save()
        eg.globalCompositeOperation = 'lighter'
        const halo = eg.createRadialGradient(
          gx + gw / 2,
          gy + gh * 0.6,
          gw * 0.3,
          gx + gw / 2,
          gy + gh * 0.6,
          gw * 1.15,
        )
        halo.addColorStop(0, 'rgba(255,170,90,0.12)')
        halo.addColorStop(1, 'rgba(255,170,90,0)')
        eg.fillStyle = halo
        eg.fillRect(gx - gw, gy - gh * 0.5, gw * 3, gh * 2)
        eg.restore()
        room(eg, gx, gy, gw, gh, rnd, !allLit)
      }
      // Sash bars, in both maps.
      for (const [ctx, color] of [
        [g, '#e6e3dc'],
        [eg, '#000'],
      ] as const) {
        ctx.fillStyle = color
        ctx.fillRect(gx, gy + gh / 2 - 2, gw, 4)
        ctx.fillRect(gx + gw / 2 - 1.5, gy, 3, gh)
      }
      // Decorations stand in front of the sash bars.
    }
  }
  // Facades are mostly seen at a grazing angle from the street, so filter them hard to keep windows crisp.
  const map = finish(c)
  const emissive = finish(ec)
  map.anisotropy = emissive.anisotropy = 16
  return { map, emissive }
}

/**
 * A lit room seen through the glass, drawn with a little perspective so the window has depth: a warm back wall with
 * a lamp, darker side walls and ceiling, a floor, and curtains or a half-drawn shade on some.
 */
function room(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rnd: () => number,
  dress: boolean,
) {
  const ix = x + w * 0.2
  const iw = w * 0.6
  const iy = y + h * 0.16
  const ih = h * 0.62
  // Back wall, with a lamp's pool of light somewhere on it.
  const lampX = ix + iw * (0.2 + rnd() * 0.6)
  const back = g.createRadialGradient(lampX, iy + ih * 0.55, 1, lampX, iy + ih * 0.55, iw * 0.9)
  back.addColorStop(0, '#ffd9a0')
  back.addColorStop(0.5, '#e9a560')
  back.addColorStop(1, '#a8652c')
  g.fillStyle = back
  g.fillRect(x, y, w, h)
  const quad = (pts: number[], color: string) => {
    g.fillStyle = color
    g.beginPath()
    g.moveTo(pts[0], pts[1])
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1])
    g.closePath()
    g.fill()
  }
  quad([x, y, x + w, y, ix + iw, iy, ix, iy], 'rgba(60,30,10,0.55)') // ceiling
  quad([x, y, ix, iy, ix, iy + ih, x, y + h], 'rgba(90,45,15,0.35)') // left wall
  quad([x + w, y, ix + iw, iy, ix + iw, iy + ih, x + w, y + h], 'rgba(90,45,15,0.45)') // right wall
  quad([x, y + h, ix, iy + ih, ix + iw, iy + ih, x + w, y + h], 'rgba(70,35,12,0.5)') // floor
  // The lamp itself.
  g.fillStyle = '#fff1d0'
  g.beginPath()
  g.ellipse(lampX, iy + ih * 0.5, w * 0.06, h * 0.035, 0, 0, Math.PI * 2)
  g.fill()
  if (!dress) return
  const r = rnd()
  if (r < 0.35) {
    // Curtains drawn to the sides.
    for (const [cx, dir] of [
      [x, 1],
      [x + w, -1],
    ] as const) {
      const cg = g.createLinearGradient(cx, 0, cx + dir * w * 0.22, 0)
      cg.addColorStop(0, 'rgba(110,40,30,0.95)')
      cg.addColorStop(1, 'rgba(150,60,40,0.6)')
      g.fillStyle = cg
      g.fillRect(Math.min(cx, cx + dir * w * 0.22), y, w * 0.22, h)
    }
  } else if (r < 0.6) {
    // A shade partway down, glowing through.
    const sh = h * (0.2 + rnd() * 0.3)
    const sg = g.createLinearGradient(0, y, 0, y + sh)
    sg.addColorStop(0, '#6a4524')
    sg.addColorStop(1, '#9a6a3a')
    g.fillStyle = sg
    g.fillRect(x, y, w, sh)
  }
}

/** A shopfront: a dark sign band over a lit window and a door. */
export function storefrontTextures(): { map: THREE.Texture; emissive: THREE.Texture } {
  const [c, g] = canvas(256, 128)
  const [ec, eg] = canvas(256, 128)
  g.fillStyle = '#b9b9b9'
  g.fillRect(0, 0, 256, 128)
  g.fillStyle = '#1b1d20'
  g.fillRect(0, 0, 256, 24)
  g.fillStyle = '#e6e3dc'
  g.fillRect(10, 32, 156, 90)
  g.fillRect(178, 32, 56, 96)
  g.fillStyle = '#121519'
  g.fillRect(14, 36, 148, 82)
  g.fillRect(182, 36, 48, 92)
  eg.fillStyle = '#000'
  eg.fillRect(0, 0, 256, 128)
  // Softer toward the top and back: a shop's light falls on its window display, not a flat panel.
  const glow = eg.createLinearGradient(0, 36, 0, 118)
  glow.addColorStop(0, '#8a6a44')
  glow.addColorStop(1, '#c9a06a')
  eg.fillStyle = glow
  eg.fillRect(14, 36, 148, 82)
  eg.fillStyle = '#6b5233'
  eg.fillRect(182, 36, 48, 92)
  return { map: finish(c), emissive: finish(ec) }
}

/** Lucide icon paths on a 24-unit grid, for bullets drawn on canvas. */
export const ICONS = {
  ban: ['M4.929 4.929 19.07 19.071', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'],
  left: ['m12 19-7-7 7-7', 'M19 12H5'],
  right: ['M5 12h14', 'm12 5 7 7-7 7'],
  house: [
    'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8',
    'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  ],
  pin: [
    'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0',
    'M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  ],
} as const
export type IconName = keyof typeof ICONS

/** Stroke a Lucide icon centered at (x, y), `size` px across. */
export function drawIcon(
  g: CanvasRenderingContext2D,
  icon: IconName,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  g.save()
  g.translate(x - size / 2, y - size / 2)
  g.scale(size / 24, size / 24)
  g.strokeStyle = color
  g.lineWidth = 2.4
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const d of ICONS[icon]) g.stroke(new Path2D(d))
  g.restore()
}

const FONT = `700 40px ${CANVAS_FONT}`

/**
 * A billboard in the app's style: a black pill with a hairline edge, a round colored bullet with an icon, white type,
 * and a small pointer to what it's about.
 */
export function labelTexture(
  text: string,
  bullet: string,
  icon: IconName,
  iconColor = '#000',
): { tex: THREE.Texture; aspect: number } {
  const [m] = canvas(4, 4)
  const mg = m.getContext('2d')!
  mg.font = FONT
  const h = 72
  const d = 50
  const w = Math.ceil(mg.measureText(text).width) + d + 11 + 18 + 26
  const [c, g] = canvas(w, h + 16)
  g.fillStyle = '#000'
  g.beginPath()
  g.roundRect(1, 1, w - 2, h - 2, (h - 2) / 2)
  g.moveTo(w / 2 - 12, h - 2)
  g.lineTo(w / 2, h + 14)
  g.lineTo(w / 2 + 12, h - 2)
  g.fill()
  g.strokeStyle = 'rgba(255,255,255,0.22)'
  g.lineWidth = 2
  g.beginPath()
  g.roundRect(1, 1, w - 2, h - 2, (h - 2) / 2)
  g.stroke()
  g.fillStyle = bullet
  g.beginPath()
  g.arc(11 + d / 2, h / 2, d / 2, 0, Math.PI * 2)
  g.fill()
  drawIcon(g, icon, 11 + d / 2, h / 2, 30, iconColor)
  g.font = FONT
  g.fillStyle = '#fff'
  g.textBaseline = 'middle'
  g.fillText(text, 11 + d + 18, h / 2 + 1)
  const tex = finish(c, false)
  return { tex, aspect: w / (h + 16) }
}

/**
 * The route on the road: a yellow band with soft edges and darker chevrons pointing the way. Its v runs along the
 * route (one repeat per CHEVRON_M), so scrolling the offset makes the chevrons flow forward.
 */
export const CHEVRON_M = 5
export function routeTexture(): THREE.Texture {
  const [c, g] = canvas(64, 128)
  const edge = g.createLinearGradient(0, 0, 64, 0)
  edge.addColorStop(0, 'rgba(252,204,10,0)')
  edge.addColorStop(0.14, 'rgba(252,204,10,0.95)')
  edge.addColorStop(0.86, 'rgba(252,204,10,0.95)')
  edge.addColorStop(1, 'rgba(252,204,10,0)')
  g.fillStyle = edge
  g.fillRect(0, 0, 64, 128)
  // Chevron pointing toward v = 1 (canvas top, since textures flip Y).
  g.strokeStyle = 'rgba(120,90,0,0.55)'
  g.lineWidth = 9
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(18, 78)
  g.lineTo(32, 56)
  g.lineTo(46, 78)
  g.stroke()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

/**
 * A brownstone stoop, tinted per building by vertex color like the facade. One step per unit of v: a riser below,
 * a lit tread above with a shadow under its nosing. u below 0.12 is plain stone, for the landing and cheek walls (and
 * the Mesher's default UV lands there).
 */
export const STOOP_U0 = 0.15
export function stoopTexture(): THREE.Texture {
  const [c, g] = canvas(64, 64)
  g.fillStyle = '#b9b9b9'
  g.fillRect(0, 0, 64, 64)
  // Canvas top is v = 1: the tread, then the nosing's shadow, then the riser at the bottom.
  g.fillStyle = '#d2d2d2'
  g.fillRect(10, 0, 54, 30)
  g.fillStyle = '#e4e4e4'
  g.fillRect(10, 30, 54, 3)
  g.fillStyle = '#5c5c5c'
  g.fillRect(10, 33, 54, 4)
  g.fillStyle = '#9a9a9a'
  g.fillRect(10, 37, 54, 27)
  return finish(c)
}
