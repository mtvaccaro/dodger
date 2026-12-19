import * as THREE from 'three'
import { tune } from './tuning.ts'

/**
 * Holiday decorations, kept small and still: a few windows, doors and stoops, nothing that blinks or moves, so they
 * add warmth without pulling the eye off the curb.
 */
export type Holiday = 'winter' | 'halloween' | 'july4' | 'easter'
/** What's up: the season's decorations, and which night of Hanukkah it is (0 when it isn't). */
export type Decor = { holiday: Holiday | null; hanukkahNight: number }

/** The evening of the first candle, by year. Add the next years from a Jewish calendar as they come up. */
const HANUKKAH: Record<number, [number, number]> = { 2025: [12, 14], 2026: [12, 4], 2027: [12, 24], 2028: [12, 12] }

const NY_YMD = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
})

/** Easter Sunday (Gregorian), as [month, day]. */
function easter(y: number): [number, number] {
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return [Math.floor(n / 31), (n % 31) + 1]
}

/** A month-day ("MM-DD") within year y, as a UTC day number. */
const md = (y: number, s: string) => {
  const [m, d] = s.split('-').map(Number)
  return Date.UTC(y, (m || 1) - 1, d || 1)
}

/** Within an inclusive month-day range, which may wrap the new year (like 11-28 to 01-06). */
const inRange = (day: number, from: number, to: number) =>
  from <= to ? day >= from && day <= to : day >= from || day <= to

/** Which decorations are up on a day in New York, if any. The date ranges come from the tuning. */
export function holidayOn(at: Date): Holiday | null {
  const [mo, d, y] = NY_YMD.format(at).split('/').map(Number)
  const day = Date.UTC(y, mo - 1, d)
  const [em, ed] = easter(y)
  const toEaster = (Date.UTC(y, em - 1, ed) - day) / 864e5
  if (toEaster >= -tune.easterDaysAfter && toEaster <= tune.easterDaysBefore) return 'easter'
  if (inRange(day, md(y, tune.july4Start), md(y, tune.july4End))) return 'july4'
  if (inRange(day, md(y, tune.halloweenStart), md(y, tune.halloweenEnd))) return 'halloween'
  // From a set number of days after Thanksgiving (the fourth Thursday of November) into the new year.
  const thanksgiving = 22 + ((11 - new Date(Date.UTC(y, 10, 1)).getUTCDay()) % 7)
  const start = Date.UTC(y, 10, thanksgiving + tune.winterStartAfterThanksgiving)
  if (day >= start || day <= md(y, tune.winterEnd)) return 'winter'
  return null
}

/** Which night of Hanukkah it is in New York (1 to 8), or 0. Candles are lit from the evening before day one. */
export function hanukkahNight(at: Date): number {
  const [mo, d, y] = NY_YMD.format(at).split('/').map(Number)
  const day = Date.UTC(y, mo - 1, d)
  for (const yr of [y, y - 1]) {
    const start = HANUKKAH[yr]
    if (!start) continue
    const n = Math.round((day - Date.UTC(yr, start[0] - 1, start[1])) / 864e5) + 1
    if (n >= 1 && n <= 8) return n
  }
  return 0
}

/** The day the holidays go by: the tuning's preview date if set, else now. */
export function holidayDate(now = new Date()): Date {
  return tune.previewDate ? new Date(`${tune.previewDate}T19:00:00-05:00`) : now
}

/**
 * What's up today. The tuning's holiday mode wins, then `?holiday=` in the URL, then the calendar. `hanukkah` shows
 * Christmas and Hanukkah together; the tuning's Hanukkah night overrides which night it is.
 */
export function currentDecor(param: string | null, now = new Date()): Decor {
  const mode = tune.holiday !== 'auto' ? tune.holiday : (param ?? 'auto')
  const at = holidayDate(now)
  const night = (n: number) => (tune.hanukkahNight ? tune.hanukkahNight : n)
  if (mode === 'auto') {
    const n = hanukkahNight(at)
    return { holiday: holidayOn(at), hanukkahNight: n ? night(n) : 0 }
  }
  if (mode === 'hanukkah') return { holiday: 'winter', hanukkahNight: night(8) }
  return {
    holiday: (['winter', 'halloween', 'july4', 'easter'] as const).find((h) => h === mode) ?? null,
    hanukkahNight: 0,
  }
}

/** Stoop string lights, by holiday. */
export const BULB_COLOR: Partial<Record<Holiday, string>> = { winter: '#ffe2b0', halloween: '#ff8a2a' }
export const HANUKKAH_BULB = '#9cc8ff'

/** A small light with a soft halo, added onto what's there. */
function glowDot(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, core = '#fff6e0') {
  g.save()
  g.globalCompositeOperation = 'lighter'
  const c = new THREE.Color(color)
  const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`
  const halo = g.createRadialGradient(x, y, 0, x, y, r * 3.2)
  halo.addColorStop(0, `rgba(${rgb},0.75)`)
  halo.addColorStop(0.35, `rgba(${rgb},0.25)`)
  halo.addColorStop(1, `rgba(${rgb},0)`)
  g.fillStyle = halo
  g.fillRect(x - r * 3.2, y - r * 3.2, r * 6.4, r * 6.4)
  g.restore()
  g.fillStyle = core
  g.beginPath()
  g.arc(x, y, r * 0.6, 0, Math.PI * 2)
  g.fill()
}
// ---- Door and stoop pieces.

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}

function finish(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** What hangs on the door, or nothing: an evergreen wreath, a flower wreath, or red, white and blue bunting. */
export function doorTexture(
  holiday: Holiday | null,
): { tex: THREE.Texture; glow: THREE.Texture | null; w: number; h: number; above: boolean } | null {
  if (holiday === 'winter' || holiday === 'easter') {
    const [c, g] = canvas(128, 128)
    let seed = 5
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const leaves = holiday === 'winter' ? ['#2a5a2e', '#3a7a3c', '#4f9448'] : ['#4f7a3a', '#6b9a4a', '#5a8a40']
    for (let i = 0; i < 260; i++) {
      const a = rnd() * Math.PI * 2
      const r = 34 + (rnd() - 0.5) * 18
      g.fillStyle = leaves[Math.floor(rnd() * 3)]
      g.beginPath()
      g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 5 + rnd() * 4, 0, Math.PI * 2)
      g.fill()
    }
    if (holiday === 'easter') {
      // Pastel flowers tucked into the greens.
      const petals = ['#f6c6d6', '#f9e79a', '#c9b8f0', '#ffffff', '#b8e0f6']
      for (let i = 0; i < 40; i++) {
        const a = rnd() * Math.PI * 2
        g.fillStyle = petals[Math.floor(rnd() * petals.length)]
        g.beginPath()
        g.arc(64 + Math.cos(a) * 34, 64 + Math.sin(a) * 34, 5, 0, Math.PI * 2)
        g.fill()
      }
    } else {
      g.fillStyle = '#b3261e'
      g.beginPath()
      g.moveTo(64, 100)
      g.lineTo(46, 90)
      g.lineTo(46, 110)
      g.closePath()
      g.moveTo(64, 100)
      g.lineTo(82, 90)
      g.lineTo(82, 110)
      g.closePath()
      g.fill()
      g.beginPath()
      g.arc(64, 100, 5, 0, Math.PI * 2)
      g.fill()
    }
    // Round it: light from the upper left, shadow lower right and in the hole.
    g.save()
    g.globalCompositeOperation = 'source-atop'
    const shade = g.createLinearGradient(30, 30, 100, 100)
    shade.addColorStop(0, 'rgba(255,255,220,0.18)')
    shade.addColorStop(0.6, 'rgba(0,0,0,0)')
    shade.addColorStop(1, 'rgba(0,0,0,0.35)')
    g.fillStyle = shade
    g.fillRect(0, 0, 128, 128)
    g.restore()
    // Small lights woven through it, glowing at night through the emissive map.
    const [ec, eg] = canvas(128, 128)
    eg.fillStyle = '#000'
    eg.fillRect(0, 0, 128, 128)
    const bulbs = holiday === 'winter' ? ['#ffd890', '#ffe9c0', '#ff9a60'] : ['#fff0c8']
    // Small separate points: with big halos the lights merged into one yellow ring and the wreath stopped being green.
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rnd() * 0.2
      const r = 32 + (rnd() - 0.5) * 12
      const x = 64 + Math.cos(a) * r
      const y = 64 + Math.sin(a) * r
      glowDot(eg, x, y, 1.3, bulbs[i % bulbs.length])
      g.fillStyle = '#fff3d8'
      g.beginPath()
      g.arc(x, y, 1.6, 0, Math.PI * 2)
      g.fill()
    }
    return { tex: finish(c), glow: finish(ec), w: 0.95, h: 0.95, above: false }
  }
  if (holiday === 'july4') {
    // A half-round fan of bunting: blue at the top, then red, white, red, white, red.
    const [c, g] = canvas(256, 128)
    const bands = ['#1f3a8a', '#c0262d', '#f4f1ea', '#c0262d', '#f4f1ea', '#c0262d']
    // Largest band first, so each smaller one sits on top of it.
    for (let i = bands.length - 1; i >= 0; i--) {
      g.fillStyle = bands[i]
      g.beginPath()
      g.ellipse(128, 0, 124 * ((i + 1) / bands.length), 120 * ((i + 1) / bands.length), 0, 0, Math.PI)
      g.fill()
    }
    // Pleats.
    g.strokeStyle = 'rgba(0,0,0,0.18)'
    g.lineWidth = 2
    for (let k = 1; k < 9; k++) {
      const a = (k / 9) * Math.PI
      g.beginPath()
      g.moveTo(128, 0)
      g.lineTo(128 + Math.cos(a) * 124, Math.sin(a) * 120)
      g.stroke()
    }
    return { tex: finish(c), glow: null, w: 1.6, h: 0.8, above: true }
  }
  return null
}

/** One bulb with a soft halo per tile, on black, for additive string lights. */
export function bulbTexture(color: string): THREE.Texture {
  const [c, g] = canvas(32, 32)
  g.fillStyle = '#000'
  g.fillRect(0, 0, 32, 32)
  const col = new THREE.Color(color)
  const rgb = (a: number) =>
    `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${a})`
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 14)
  r.addColorStop(0, 'rgba(255,245,225,1)')
  r.addColorStop(0.25, rgb(0.6))
  r.addColorStop(1, rgb(0))
  g.fillStyle = r
  g.fillRect(0, 0, 32, 32)
  const t = finish(c)
  t.wrapT = THREE.RepeatWrapping
  return t
}

/** A soft warm pool, for a porch light's glow on the door and the landing (drawn additively). */
export function porchGlowTexture(): THREE.Texture {
  const [c, g] = canvas(64, 64)
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,190,120,1)')
  r.addColorStop(0.4, 'rgba(255,160,90,0.4)')
  r.addColorStop(1, 'rgba(255,140,70,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  const t = finish(c)
  t.wrapT = THREE.RepeatWrapping
  return t
}

/** One bulb as a sprite: a white-hot core and a soft halo, tinted per point by vertex color. */
export function bulbSprite(): THREE.Texture {
  const [c, g] = canvas(64, 64)
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,1)')
  r.addColorStop(0.18, 'rgba(255,255,255,0.9)')
  r.addColorStop(0.45, 'rgba(255,255,255,0.25)')
  r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  return finish(c)
}
