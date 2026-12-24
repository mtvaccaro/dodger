// Contrast and color-blind checks over the shipped colors (color system A, docs/spikes/color-system.md), so a later
// color edit that makes text hard to read or puts two parking colors too close fails `npm test`.
// The math is the spike's (scripts/spike/color-system.mjs): WCAG 2 ratio, APCA Lc, OKLab distance and Machado 2009
// color-blind simulation.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND, INK, MUTED, SCORE_COLOR, ZONE_COLOR } from '../src/ui/colors.ts'

const root = join(import.meta.dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

// ---------------------------------------------------------------- color math
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const rgb = (h: string) => {
  const x = h.replace('#', '')
  const full = x.length === 3 ? [...x].map((c) => c + c).join('') : x.slice(0, 6)
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
}
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map(toLin)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const wcag = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** APCA 0.0.98G-4g Lc, as an absolute value. */
function apca(text: string, bg: string) {
  const Y = (h: string) => {
    const [r, g, b] = rgb(h).map((c) => c ** 2.4)
    const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
    return y < 0.022 ? y + (0.022 - y) ** 1.414 : y
  }
  const yt = Y(text)
  const yb = Y(bg)
  if (Math.abs(yb - yt) < 0.0005) return 0
  if (yb > yt) {
    const s = (yb ** 0.56 - yt ** 0.57) * 1.14
    return s < 0.1 ? 0 : (s - 0.027) * 100
  }
  const s = (yb ** 0.65 - yt ** 0.62) * 1.14
  return s > -0.1 ? 0 : Math.abs((s + 0.027) * 100)
}
function oklab([r, g, b]: number[]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
const MACHADO = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
}
type Vision = keyof typeof MACHADO | 'normal'
const seen = (h: string, v: Vision) => {
  const lin = rgb(h).map(toLin)
  if (v === 'normal') return oklab(lin)
  return oklab(MACHADO[v].map((row) => Math.min(1, Math.max(0, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]))))
}
/** OKLab distance ×100. */
const dE = (a: string, b: string, v: Vision = 'normal') => {
  const p = seen(a, v)
  const q = seen(b, v)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 100
}

// ---------------------------------------------------------------- tokens as shipped
/** The hex custom properties in a file's first :root block, with var() references resolved. */
function rootTokens(css: string) {
  const block = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')))
  const raw = new Map<string, string>()
  for (const m of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) raw.set(m[1], m[2].trim())
  const get = (k: string, depth = 0): string => {
    const v = raw.get(k)
    if (!v) throw new Error(`--${k} is not in :root`)
    const ref = v.match(/^var\(--([\w-]+)\)$/)
    if (ref && depth < 5) return get(ref[1], depth + 1)
    if (!/^#[0-9a-f]{3,8}$/i.test(v)) throw new Error(`--${k} is ${v}, not a hex color`)
    return v
  }
  return get
}

// WCAG 2 AA and APCA Lc by role: body text, secondary content, large text, and non-text UI.
const NEED = { body: [4.5, 75], content: [4.5, 60], large: [3, 45], ui: [3, 30] } as const
type Role = keyof typeof NEED

function checkPairs(name: string, get: (k: string) => string, pairs: [string, string, Role][]) {
  describe(name, () => {
    it.each(pairs)('--%s on --%s reads as %s', (fg, bg, role) => {
      const [w, l] = NEED[role]
      expect(wcag(get(fg), get(bg)), 'WCAG 2 ratio').toBeGreaterThanOrEqual(w)
      expect(apca(get(fg), get(bg)), 'APCA Lc').toBeGreaterThanOrEqual(l)
    })
  })
}

checkPairs('app text and controls (src/ui/tokens.css)', rootTokens(read('src/ui/tokens.css')), [
  ['text', 'bg', 'body'],
  ['text', 'surface-2', 'body'],
  ['text-2', 'bg', 'content'],
  ['text-2', 'surface-2', 'content'],
  ['text-3', 'bg', 'large'],
  ['text-3', 'surface-2', 'large'],
  ['go-ink', 'go', 'body'],
  ['signal-ink', 'signal', 'body'],
  ['link', 'bg', 'content'],
  ['link', 'surface-2', 'content'],
  ['selected-ink', 'selected', 'content'],
  ['text', 'selected-tint', 'body'],
  ['focus', 'bg', 'ui'],
  ['legal-text', 'surface-2', 'content'],
  ['sweep-text', 'surface-2', 'content'],
  ['warning-text', 'surface-2', 'content'],
  ['metered-text', 'surface-2', 'content'],
  ['warning-text', 'warning-tint', 'large'], // the due move card: the time, large
  ['text-2', 'warning-tint', 'content'],
  ['sweep-text', 'danger-tint', 'large'], // the late move card
  ['text-2', 'danger-tint', 'content'],
  ['legal-text', 'legal-tint', 'content'], // the Spot saved callout
  ['green', 'surface-2', 'ui'],
  ['red', 'surface-2', 'ui'],
  ['purple', 'surface-2', 'ui'],
  ['warning', 'surface-2', 'ui'],
  ['zone-mid', 'bg', 'ui'],
])

const sitePairs: [string, string, Role][] = [
  ['text-primary', 'bg-base', 'body'],
  ['text-primary', 'bg-card', 'body'],
  ['text-body', 'bg-base', 'content'],
  ['text-body', 'bg-card', 'content'],
  ['text-tertiary', 'bg-base', 'large'],
  ['accent', 'bg-base', 'content'],
  ['accent', 'bg-card', 'content'],
]
checkPairs('landing page (site/index.html)', rootTokens(read('site/index.html')), [
  ...sitePairs,
  ['signal-ink', 'signal', 'body'],
  ['band-text', 'band', 'body'],
  ['band-text-2', 'band', 'content'],
  ['band-text-2', 'band-card', 'content'],
  ['accent', 'band', 'content'],
])
checkPairs('The Curb, help and privacy (site/curb/curb.css)', rootTokens(read('site/curb/curb.css')), sitePairs)

describe('map colors (src/ui/colors.ts)', () => {
  const tokens = rootTokens(read('src/ui/tokens.css'))
  const surface = tokens('surface-2')
  const lines = {
    legal: BRAND.legal,
    sweep: BRAND.sweep,
    metered: BRAND.purple,
    noParking: BRAND.noParking,
    route: BRAND.yellow,
  }
  // Sweep is always drawn dashed, so a pair with it may lean on the pattern down to 6; every other pair needs 8.
  const dashed = new Set(['sweep'])
  const names = Object.keys(lines) as (keyof typeof lines)[]
  const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b] as const))

  it.each(pairs)('%s and %s stay apart, for normal and color-blind vision', (a, b) => {
    expect(dE(lines[a], lines[b]), 'normal vision').toBeGreaterThanOrEqual(15)
    const floor = dashed.has(a) || dashed.has(b) ? 6 : 8
    expect(
      Math.min(dE(lines[a], lines[b], 'protan'), dE(lines[a], lines[b], 'deutan')),
      'protan/deutan',
    ).toBeGreaterThanOrEqual(floor)
  })

  it.each(names)('%s shows against the card surface', (k) => {
    expect(wcag(lines[k], surface)).toBeGreaterThanOrEqual(3)
  })

  it('the warning amber stays apart from the route yellow and sweep red', () => {
    expect(dE(BRAND.warning, BRAND.yellow)).toBeGreaterThanOrEqual(15)
    expect(dE(BRAND.warning, BRAND.sweep)).toBeGreaterThanOrEqual(15)
  })

  // Score badges (ScoreBadge.tsx, and the drive's .grade): the number on a pill filled with its band's color. Bold
  // numerals: WCAG AA for normal text, and APCA Lc 45. APCA asks Lc 60 of 16px bold; the mid-scale fills reach 45 to 59
  // with black, and no ink does better on all of them, so 45 is the floor that catches a real regression.
  const chipInk = (() => {
    const css = read('src/index.css')
    const rule = css.slice(css.indexOf('\n.score-badge {'), css.indexOf('}', css.indexOf('\n.score-badge {')))
    const m = rule.match(/\n\s*color:\s*var\(--([\w-]+)\)\s*;/)
    if (!m) throw new Error('.score-badge has no token text color')
    return tokens(m[1])
  })()
  it.each(Object.entries(SCORE_COLOR))('score %s chip text reads on its fill', (_, fill) => {
    expect(wcag(chipInk, fill), 'WCAG 2 ratio').toBeGreaterThanOrEqual(4.5)
    expect(apca(chipInk, fill), 'APCA Lc').toBeGreaterThanOrEqual(45)
  })

  it('the score scale keeps yellow off it, and its greens get lighter as the score goes up', () => {
    expect(Object.values(SCORE_COLOR).map((c) => c.toLowerCase())).not.toContain(BRAND.yellow.toLowerCase())
    expect(lum(SCORE_COLOR[9])).toBeGreaterThan(lum(SCORE_COLOR[8]))
    expect(lum(SCORE_COLOR[8])).toBeGreaterThan(lum(SCORE_COLOR[7]))
  })
})

// The map, canvas and 3D code can't read CSS variables, so colors.ts repeats the colors it shares with tokens.css.
describe('colors.ts mirrors tokens.css', () => {
  const tokens = rootTokens(read('src/ui/tokens.css'))
  const same: [string, string, string][] = [
    ['BRAND.yellow', BRAND.yellow, 'dodger-yellow'],
    ['BRAND.black', BRAND.black, 'curb-black'],
    ['BRAND.legal', BRAND.legal, 'green'],
    ['BRAND.sweep', BRAND.sweep, 'red'],
    ['BRAND.purple', BRAND.purple, 'purple'],
    ['BRAND.warning', BRAND.warning, 'warning'],
    ['ZONE_COLOR.yellow', ZONE_COLOR.yellow, 'zone-mid'],
    ['MUTED', MUTED, 'surface-3'],
    ['SCORE_COLOR[9]', SCORE_COLOR[9], 'legal-text'],
    ['INK.bg', INK.bg, 'bg'],
    ['INK.line2', INK.line2, 'line-2'],
  ]
  it.each(same)('%s is --%s', (_, js, token) => {
    expect(js.toLowerCase()).toBe(tokens(token).toLowerCase())
  })
})
