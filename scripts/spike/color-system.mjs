// Color-system spike: generate perceptually even OKLCH ramps, three candidate systems (directions A, B, C), and the
// contrast (WCAG 2 and APCA) and color-blind checks for every text and parking pair. No dependencies.
//
//   node scripts/spike/color-system.mjs
//
// Writes docs/spikes/color-system/: tokens-<d>.json, direction-<d>.css (an override the screenshot script injects into
// the live site and app), colors-<d>.json (map colors swapped into src/ui/colors.ts for screenshots) and checks.md.
import { writeFile, mkdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const outDir = join(root, 'docs', 'spikes', 'color-system')

// ---------------------------------------------------------------- color math (OKLab, sRGB, WCAG, APCA, CVD)
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
const hexToRgb = (h) => { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) }
const rgbToHex = (rgb) => '#' + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')
function linToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
function oklabToLin([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
}
const hexToOklab = (h) => linToOklab(hexToRgb(h).map(toLin))
export function hexToOklch(h) { const [L, a, b] = hexToOklab(h); return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360] }
const inGamut = (lin) => lin.every((c) => c >= -1e-4 && c <= 1 + 1e-4)
/** OKLCH to hex, reducing chroma (hue and lightness held) until it fits sRGB. */
export function oklch(L, C, h) {
  const rad = (h * Math.PI) / 180
  let lo = 0, hi = C
  if (inGamut(oklabToLin([L, C * Math.cos(rad), C * Math.sin(rad)]))) lo = C
  else for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (inGamut(oklabToLin([L, mid * Math.cos(rad), mid * Math.sin(rad)]))) lo = mid; else hi = mid }
  return rgbToHex(oklabToLin([L, lo * Math.cos(rad), lo * Math.sin(rad)]).map(toGam))
}
const relLum = (h) => { const [r, g, b] = hexToRgb(h).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const wcag = (a, b) => { const [x, y] = [relLum(a), relLum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
/** APCA 0.0.98G-4g lightness contrast Lc (text on background); negative = light text on dark. */
export function apca(text, bg) {
  const Y = (h) => { const [r, g, b] = hexToRgb(h).map((c) => c ** 2.4); let y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b; return y < 0.022 ? y + (0.022 - y) ** 1.414 : y }
  const yt = Y(text), yb = Y(bg)
  if (Math.abs(yb - yt) < 0.0005) return 0
  if (yb > yt) { const s = (yb ** 0.56 - yt ** 0.57) * 1.14; return s < 0.1 ? 0 : (s - 0.027) * 100 }
  const s = (yb ** 0.65 - yt ** 0.62) * 1.14; return s > -0.1 ? 0 : (s + 0.027) * 100
}
// Machado, Oliveira & Fernandes (2009), severity 1.0, on linear RGB: the model the dataviz skill's thresholds use.
const MACHADO = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}
const sim = (h, kind) => { const lin = hexToRgb(h).map(toLin); if (!kind) return linToOklab(lin); const M = MACHADO[kind]; return linToOklab(M.map((row) => Math.min(1, Math.max(0, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])))) }
export const dE = (a, b, kind) => { const p = sim(a, kind), q = sim(b, kind); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 100 }

// ---------------------------------------------------------------- primitive ramps
// One lightness scale for every hue, so step 500 of any ramp has the same perceived lightness (OKLCH L) as step 500 of
// any other. Chroma peaks where the hue can carry it and tapers toward white and black; out-of-gamut chroma is cut.
const STEPS = { 50: 0.975, 100: 0.945, 200: 0.9, 300: 0.83, 400: 0.75, 500: 0.67, 600: 0.59, 700: 0.51, 800: 0.42, 900: 0.33, 950: 0.26 }
const DEEP = { 960: 0.22, 975: 0.185, 990: 0.155 } // neutral grounds for dark UI
function ramp(h, peakC, peakL = 0.62) {
  const r = {}
  for (const [k, L] of Object.entries(STEPS)) {
    const t = Math.max(0, 1 - Math.abs(L - peakL) / 0.7)
    r[k] = oklch(L, peakC * (0.25 + 0.75 * t ** 1.3), h)
  }
  return r
}
function neutral(h, c) {
  const r = {}
  for (const [k, L] of Object.entries({ ...STEPS, ...DEEP })) r[k] = oklch(L, c * (L > 0.9 ? 0.5 : 1), h)
  return r
}
const BRAND_YELLOW = '#FFD60A'
const [yL, yC, yH] = hexToOklch(BRAND_YELLOW)
const yellow = ramp(yH, 0.2, 0.86)
yellow[200] = BRAND_YELLOW.toLowerCase() // the mark sits exactly on step 200 (OKLCH L 0.89)

export const PRIMITIVES = {
  yellow,
  green: ramp(158, 0.16, 0.66), // legal: a blue-leaning green, so it separates from sweep red under deutan vision
  red: ramp(27, 0.19, 0.6), // sweep
  orange: ramp(72, 0.19, 0.72), // warning: amber, placed by search to sit 15+ ΔE from both brand yellow and sweep red
  violet: ramp(305, 0.17, 0.58), // metered
  periwinkle: ramp(275, 0.16, 0.6), // A's secondary: the OKLCH complement of yellow (h 95 + 180)
  signgreen: ramp(163, 0.12, 0.5), // B's secondary: NYC street-name sign green
  ink: ramp(262, 0.17, 0.5), // C's secondary: ink blue
  slate: neutral(255, 0.014), // A and C neutrals
  graphite: neutral(75, 0.01), // B neutrals
  gray: neutral(0, 0), // today's pure grays, for comparison
}

// ---------------------------------------------------------------- the three directions
const P = PRIMITIVES
const S = P.slate, G = P.graphite
/** Parking semantics shared by every direction on a dark map: these are a code, not a mood, so they don't change. */
const parkingDark = {
  legal: P.green[400], sweep: P.red[500], metered: P.violet[400], warning: P.orange[400], 'no-parking': null, unknown: null,
  'legal-text': P.green[300], 'sweep-text': P.red[300], 'warning-text': P.orange[300], 'metered-text': P.violet[300],
  'duration-1': P.green[800], 'duration-2': P.green[700], 'duration-3': P.green[500], 'duration-4': P.green[300],
}

export const DIRECTIONS = {
  a: {
    name: 'Signal on slate',
    summary: 'Cool slate grounds and a periwinkle secondary, the color-wheel complement of Dodger yellow. Yellow is kept for the car, the route and one call to action per screen.',
    neutrals: 'slate', secondary: 'periwinkle',
    app: {
      ground: S[990], 'surface-1': S[975], 'surface-2': S[960], 'surface-3': S[950], 'border-subtle': S[900], border: S[800],
      'text-primary': S[50], 'text-secondary': S[300], 'text-tertiary': S[400],
      action: S[50], 'action-ink': S[990], signal: BRAND_YELLOW, 'signal-ink': S[990],
      link: P.periwinkle[300], focus: P.periwinkle[300], selected: P.periwinkle[300], 'selected-ink': S[990], 'selected-tint': P.periwinkle[950],
      info: P.periwinkle[300], ...parkingDark, 'no-parking': S[600], unknown: S[500],
    },
    site: { mode: 'dark', ground: S[990], 'surface-1': S[975], 'surface-2': S[960], cta: BRAND_YELLOW, 'cta-ink': S[990], wash: P.periwinkle[900], band: P.periwinkle[950], 'band-card': P.periwinkle[900], 'band-text': P.periwinkle[50], 'band-text-2': P.periwinkle[200] },
  },
  b: {
    name: 'Asphalt and sign green',
    summary: 'Warm graphite grounds and a deep street-sign green that doubles as the legal color, so the brand color and the good outcome are one idea. Yellow stays the mark and the route.',
    neutrals: 'graphite', secondary: 'signgreen',
    app: {
      ground: G[990], 'surface-1': G[975], 'surface-2': G[960], 'surface-3': G[950], 'border-subtle': G[900], border: G[800],
      'text-primary': G[50], 'text-secondary': G[300], 'text-tertiary': G[400],
      action: G[50], 'action-ink': G[990], signal: BRAND_YELLOW, 'signal-ink': G[990],
      link: P.signgreen[300], focus: P.yellow[300], selected: P.signgreen[300], 'selected-ink': G[990], 'selected-tint': P.signgreen[950],
      info: P.signgreen[300], ...parkingDark, legal: P.signgreen[400], 'legal-text': P.signgreen[300], 'duration-1': P.signgreen[800], 'duration-2': P.signgreen[700], 'duration-3': P.signgreen[500], 'duration-4': P.signgreen[300],
      'no-parking': G[600], unknown: G[500],
    },
    site: { mode: 'dark', ground: G[990], 'surface-1': G[975], 'surface-2': G[960], cta: BRAND_YELLOW, 'cta-ink': G[990], wash: P.signgreen[900], band: P.signgreen[950], 'band-card': P.signgreen[900], 'band-text': P.signgreen[50], 'band-text-2': P.signgreen[200] },
  },
  c: {
    name: 'Paper and ink',
    summary: 'The landing page moves to a cool white page with ink-blue type and actions; the app keeps slate night grounds. Yellow is a solid fill only: the mark, the car, the route.',
    neutrals: 'slate', secondary: 'ink',
    app: {
      ground: S[990], 'surface-1': S[975], 'surface-2': S[960], 'surface-3': S[950], 'border-subtle': S[900], border: S[800],
      'text-primary': S[50], 'text-secondary': S[300], 'text-tertiary': S[400],
      action: S[50], 'action-ink': S[990], signal: BRAND_YELLOW, 'signal-ink': S[990],
      link: P.ink[300], focus: P.ink[300], selected: P.ink[300], 'selected-ink': S[990], 'selected-tint': P.ink[950],
      info: P.ink[300], ...parkingDark, 'no-parking': S[600], unknown: S[500],
    },
    site: {
      mode: 'light', ground: S[50], 'surface-1': '#ffffff', 'surface-2': S[100], 'text-primary': P.ink[950], 'text-secondary': S[700], 'text-tertiary': S[600],
      'border-subtle': S[200], border: S[300], cta: P.ink[700], 'cta-ink': '#ffffff', link: P.ink[700], focus: P.ink[600], selected: P.ink[700], 'selected-ink': '#ffffff',
      wash: P.ink[100], band: P.ink[950], 'band-card': P.ink[900], 'band-text': P.ink[50], 'band-text-2': P.ink[200], legal: P.green[700], sweep: P.red[700], warning: P.orange[800], 'legal-text': P.green[700], 'sweep-text': P.red[700], 'warning-text': P.orange[800], 'metered-text': P.violet[700], metered: P.violet[600], info: P.ink[700],
    },
  },
}

// ---------------------------------------------------------------- checks
const TODAY = {
  name: 'Today (brand v0.1)',
  app: { ground: '#000000', 'surface-1': '#0b0b0b', 'surface-2': '#161616', 'surface-3': '#202020', 'text-primary': '#ffffff', 'text-secondary': '#9b9b9b',
    'text-tertiary': '#666666', action: '#ffffff', 'action-ink': '#000000', signal: BRAND_YELLOW, 'signal-ink': '#000000', link: '#ffffff', focus: BRAND_YELLOW,
    selected: BRAND_YELLOW, 'selected-ink': '#000000', info: '#3d8bff', legal: '#32ae71', sweep: '#e97762', metered: '#b933ad', warning: '#f4a636', 'legal-text': '#32ae71', 'sweep-text': '#e97762', 'warning-text': '#f4a636', 'metered-text': '#b933ad', 'no-parking': '#6b6b6b', unknown: '#8a8a8a' },
}
const TEXT_PAIRS = [
  ['text-primary', 'ground', 'body'], ['text-primary', 'surface-2', 'body'], ['text-secondary', 'ground', 'content'], ['text-secondary', 'surface-2', 'content'],
  ['text-tertiary', 'ground', 'large'], ['text-tertiary', 'surface-2', 'large'], ['action-ink', 'action', 'body'], ['signal-ink', 'signal', 'body'],
  ['link', 'ground', 'content'], ['link', 'surface-2', 'content'], ['selected-ink', 'selected', 'content'], ['focus', 'ground', 'ui'],
  ['legal-text', 'surface-2', 'content'], ['sweep-text', 'surface-2', 'content'], ['warning-text', 'surface-2', 'content'], ['metered-text', 'surface-2', 'content'], ['info', 'surface-2', 'content'],
  ['legal', 'surface-2', 'ui'], ['sweep', 'surface-2', 'ui'], ['metered', 'surface-2', 'ui'], ['no-parking', 'surface-2', 'ui'], ['signal', 'ground', 'ui'],
]
// WCAG 2 AA by role; APCA Lc targets (absolute): body 75, large or bold 60, non-text and focus 45.
const NEED = { body: [4.5, 75], content: [4.5, 60], large: [3, 45], ui: [3, 30] }
function textRows(t) {
  return TEXT_PAIRS.filter(([f, b]) => t[f] && t[b]).map(([f, b, role]) => {
    const w = wcag(t[f], t[b]), lc = Math.abs(apca(t[f], t[b]))
    const [nw, nl] = NEED[role]
    return { pair: `${f} on ${b}`, fg: t[f], bg: t[b], role, wcag: w, apca: lc, ok: w >= nw && lc >= nl ? 'pass' : w >= nw ? 'WCAG only' : 'fail' }
  })
}
/** The parking set as drawn on the map: every pair can sit next to another, so all pairs are checked (dataviz "pairs all"). */
function cvdRows(t) {
  const keys = ['legal', 'sweep', 'metered', 'no-parking', 'signal'].filter((k) => t[k])
  const rows = []
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const a = t[keys[i]], b = t[keys[j]]
    const d = { normal: dE(a, b), protan: dE(a, b, 'protan'), deutan: dE(a, b, 'deutan'), tritan: dE(a, b, 'tritan') }
    const worst = Math.min(d.protan, d.deutan)
    rows.push({ pair: `${keys[i]} / ${keys[j]}`, ...d, verdict: d.normal < 15 ? 'fail' : worst >= 8 ? 'pass' : worst >= 6 ? 'needs pattern' : 'pattern required' })
  }
  return rows
}
/** Status colors in the UI (always with an icon and words): only normal-vision distance and lightness order matter. */
function statusRows(t) {
  const keys = ['legal', 'warning', 'sweep', 'signal'].filter((k) => t[k])
  const rows = []
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const a = t[keys[i]], b = t[keys[j]]
    rows.push({ pair: `${keys[i]} / ${keys[j]}`, normal: dE(a, b), protan: dE(a, b, 'protan'), deutan: dE(a, b, 'deutan'), tritan: dE(a, b, 'tritan'), verdict: dE(a, b) >= 15 ? 'pass' : 'fail' })
  }
  return rows
}
const f2 = (n) => n.toFixed(2), f0 = (n) => n.toFixed(0)
function table(rows, cols) {
  return ['| ' + cols.map((c) => c[0]).join(' | ') + ' |', '|' + cols.map(() => '---').join('|') + '|', ...rows.map((r) => '| ' + cols.map((c) => c[1](r)).join(' | ') + ' |')].join('\n')
}
const sw = (h) => `\`${h}\``

// ---------------------------------------------------------------- CSS overrides for the screenshots
function siteCss(d) {
  const a = d.app, s = d.site, light = s.mode === 'light'
  const v = (k) => s[k] ?? a[k]
  return `/* Direction ${d.key.toUpperCase()}: ${d.name}. Injected over site/index.html for before/after screenshots only. */
:root{
  --bg-base:${v('ground')};--bg-surface:${v('surface-1')};--bg-card:${v('surface-2')};--bg-footer:${v('surface-1')};
  --border-subtle:${v('border-subtle')};--border-medium:${v('border')};--border-accent:${v('selected')};
  --text-primary:${v('text-primary')};--text-body:${v('text-secondary')};--text-muted:${v('text-secondary')};--text-tertiary:${v('text-tertiary')};
  --accent:${v('selected')};--accent-bright:${v('focus')};--accent-glow:transparent;--accent-subtle:transparent;
  --success:${v('legal')};--g:${v('legal')};--y:${a.signal};--o:${v('sweep')};
  ${light ? 'color-scheme:light;' : ''}
}
body::before{opacity:0}
${light ? `.nav.scrolled{background:${v('ground')}e6}
.hero .display-headline,.display-headline{color:${v('text-primary')}}
.card{box-shadow:0 1px 2px ${v('border')},0 8px 24px -12px ${v('border')}}` : ''}
.btn-primary{background:${s.cta};color:${s['cta-ink']};border-color:${s.cta};box-shadow:none;animation:none}
.btn-primary:hover{border-color:${s.cta};box-shadow:none;filter:brightness(1.06)}
.nav .btn-primary{background:transparent;color:${v('text-primary')};border-color:${v('border')}}
.btn-secondary{border-color:${v('border')}}
.hero-orb{background:radial-gradient(ellipse at center bottom,${s.wash}${light ? '' : 'aa'} 0%,transparent 65%)}
.now-in b{color:${v('text-primary')}}
.phone{box-shadow:0 40px 80px -20px #000a,inset 0 0 0 1px #ffffff26}
.lockscreen,.pushes{background:radial-gradient(120% 70% at 50% 110%,${a['selected-tint']},transparent 60%),linear-gradient(${a['surface-2']},${a.ground})}
.media{background:none}
.seg-thumb{background:${v('selected')};box-shadow:none}
.route::before{background:linear-gradient(${a['duration-4']},${a['duration-2']} 60%,${a.sweep})}
.rm-route{filter:none}
.rm-pin text{fill:${a['text-primary']}}
.rk .n{color:${a['text-primary']};box-shadow:inset 0 0 0 2px ${a.selected}}
.rk .sc{color:${a['text-primary']};border-color:${a.border}}
.rank.go .rk li.top{background:${a['selected-tint']};box-shadow:inset 0 0 0 1px ${a.selected}}
[data-state=b] .life-toggle::before{background:${v('selected')}}
.ev.ok .ic{background:${v('legal')};color:${a.ground}}
.tally .v>.b{color:${v('text-primary')}}
.core .ring{background:radial-gradient(circle,${s.wash},transparent 70%)}
.core .ring::before{border-color:${v('border')}}
.core .disc{box-shadow:none}
.pill{color:${v('text-secondary')};border-color:${v('border')}}
.mode[aria-checked=true]{border-color:${v('selected')};background:${light ? v('wash') : a['selected-tint']}}
.mode[aria-checked=true] .ic{background:${v('selected')};color:${v('selected-ink')}}
.curbmap{background:${a['surface-1']}}
.days button[aria-checked=true]{background:${v('selected')};border-color:${v('selected')};color:${v('selected-ink')}}
#curbs path.lit{filter:none}
.curbmap figcaption b{color:${a['text-primary']}}
.fact b{color:${v('text-primary')}}
.curb-teaser .go{color:${v('link')}}
.faq summary::after{color:${v('text-secondary')}}
.status.off{color:${v('warning')}}.status.off .dot{background:${v('warning')};box-shadow:none}
.dot{box-shadow:none}
/* The secondary as a section ground: alternate sections sit on the deep secondary, the rest on the neutral. */
.life,#data,#get{background:${s.band};--bg-card:${s['band-card']};--bg-surface:${s['band-card']};--text-primary:${s['band-text']};--text-body:${s['band-text-2']};--text-muted:${s['band-text-2']};--text-tertiary:${s['band-text-2']};--border-subtle:${s['band-card']};--border-medium:${s['band-text-2']}55;color:${s['band-text']}}
.life h2,#data h2,#get h2{color:${s['band-text']}}
.life .hl-muted,#data .hl-muted{color:${s['band-text-2']}}
`
}
function appCss(d) {
  const a = d.app
  return `/* Direction ${d.key.toUpperCase()}: ${d.name}. Injected over the app for before/after screenshots only. */
:root{
  --bg:${a.ground};--surface:${a['surface-1']};--surface-2:${a['surface-2']};--surface-3:${a['surface-3']};
  --line:${a['border-subtle']};--line-2:${a.border};--text:${a['text-primary']};--text-2:${a['text-secondary']};--text-3:${a['text-tertiary']};
  --go:${a.action};--go-ink:${a['action-ink']};--signal:${a.signal};--link:${a.link};--info:${a.info};
  --green:${a.legal};--yellow:${a.signal};--orange:${a.warning};--red:${a.sweep};--purple:${a.metered};
}
.topbar{background:linear-gradient(${a.ground}ee 0%,${a.ground}88 55%,${a.ground}00)}
.toggle input:checked{background:${a.selected};box-shadow:inset 0 0 0 1px ${a.selected}}
.toggle input:focus-visible{outline-color:${a.focus}}
.side-pick-row button.on,.report-reason.on{border-color:${a.selected};background:${a['selected-tint']}}
.view-switch button[aria-checked='true']{background:${a.selected};color:${a['selected-ink']}}
.callout.warn{--tone:${a.warning}}
.home-line.off .home-line-icon,.toast-text .warn{color:${a.warning}}
.move-hero.due{background:${a.warning}}
button.ghost,.home-buttons button:not(.primary){color:${a.link}}
`
}
/** Map and canvas colors (src/ui/colors.ts), swapped in the dev server's module for the screenshots. */
function mapColors(d) {
  const a = d.app
  return {
    '#32AE71': a.legal, '#E97762': a.sweep, '#6B6B6B': a['no-parking'], '#8A8A8A': a.unknown, '#B933AD': a.metered,
    '#98C23E': a['duration-3'], '#F4A636': a.warning, "'#5c5c5c'": `'${a['no-parking']}'`, "'#3d3d3d'": `'${a['surface-3']}'`,
    // Walk-time zones and score bands stop borrowing brand yellow: zones take the secondary, scores the legal ramp.
    'yellow: BRAND.yellow': `yellow: '${a.selected}'`, '7: BRAND.yellow': `7: '${a['duration-2']}'`,
    // The route explainer and the parked card used brand yellow for "2 days" and "due": the legal ramp and warning now.
    'const Y = BRAND.yellow': `const Y = '${a['duration-2']}'`, 'due: BRAND.yellow': `due: '${a.warning}'`,
    "'#1d1d1d'": `'${a['surface-2']}'`, "'#2a2a2a'": `'${a['surface-3']}'`,
  }
}

// ---------------------------------------------------------------- write
await mkdir(outDir, { recursive: true })
let md = `# Color system checks\n\nGenerated by \`scripts/spike/color-system.mjs\`. WCAG 2 targets: body 4.5:1, large or bold 3:1, focus and UI 3:1. APCA targets (absolute Lc): body 75, large or bold 60, UI 45. "WCAG only" passes WCAG 2 AA but misses the APCA target. Parking pairs: OKLab ΔE×100, normal vision must be 15 or more; under protan and deutan simulation (Machado 2009) 8 or more passes on color alone, 6 to 8 needs the dash or label already used, under 6 means the pair must never rely on color.\n\n## Primitive ramps (OKLCH)\n\n`
md += table(Object.entries(PRIMITIVES), [['ramp', ([k]) => k], ...Object.keys({ ...STEPS, ...DEEP }).map((s) => [s, ([, r]) => (r[s] ? sw(r[s]) : '')])]) + '\n'
for (const d of [TODAY, ...Object.entries(DIRECTIONS).map(([key, v]) => ({ key, ...v }))]) {
  md += `\n## ${d.key ? `Direction ${d.key.toUpperCase()}: ` : ''}${d.name}\n\n### App text and UI (dark)\n\n`
  md += table(textRows(d.app), [['pair', (r) => r.pair], ['fg', (r) => sw(r.fg)], ['bg', (r) => sw(r.bg)], ['role', (r) => r.role], ['WCAG', (r) => f2(r.wcag)], ['APCA Lc', (r) => f0(r.apca)], ['result', (r) => r.ok]])
  md += `\n\n### Parking colors on the map (all pairs)\n\n`
  md += table(cvdRows(d.app), [['pair', (r) => r.pair], ['normal', (r) => f0(r.normal)], ['protan', (r) => f0(r.protan)], ['deutan', (r) => f0(r.deutan)], ['tritan', (r) => f0(r.tritan)], ['result', (r) => r.verdict]])
  md += `\n\n### Status colors in the UI (icon and words always present)\n\n`
  md += table(statusRows(d.app), [['pair', (r) => r.pair], ['normal', (r) => f0(r.normal)], ['protan', (r) => f0(r.protan)], ['deutan', (r) => f0(r.deutan)], ['tritan', (r) => f0(r.tritan)], ['result', (r) => r.verdict]])
  if (d.site?.mode === 'light') {
    md += `\n\n### Site text and UI (light)\n\n`
    const t = { ...d.app, ...d.site, action: d.site.cta, 'action-ink': d.site['cta-ink'] }
    md += table(textRows(t), [['pair', (r) => r.pair], ['fg', (r) => sw(r.fg)], ['bg', (r) => sw(r.bg)], ['role', (r) => r.role], ['WCAG', (r) => f2(r.wcag)], ['APCA Lc', (r) => f0(r.apca)], ['result', (r) => r.ok]])
  }
  md += '\n'
  if (d.key) {
    await writeFile(join(outDir, `direction-${d.key}.css`), siteCss(d) + '\n' + appCss(d))
    await writeFile(join(outDir, `colors-${d.key}.json`), JSON.stringify(mapColors(d), null, 2) + '\n')
    await writeFile(join(outDir, `tokens-${d.key}.json`), JSON.stringify({ name: d.name, summary: d.summary, neutrals: PRIMITIVES[d.neutrals], secondary: PRIMITIVES[d.secondary], app: d.app, site: d.site }, null, 2) + '\n')
  }
}
await writeFile(join(outDir, 'checks.md'), md)
await writeFile(join(outDir, 'primitives.json'), JSON.stringify(PRIMITIVES, null, 2) + '\n')
console.log('yellow oklch', yL.toFixed(3), yC.toFixed(3), yH.toFixed(1))
for (const d of [TODAY, ...Object.entries(DIRECTIONS).map(([key, v]) => ({ key, ...v }))]) {
  const fails = textRows(d.app).filter((r) => r.ok !== 'pass').map((r) => `${r.pair} ${r.ok} ${f2(r.wcag)}/${f0(r.apca)}`)
  const cv = cvdRows(d.app).filter((r) => r.verdict !== 'pass').map((r) => `${r.pair} ${r.verdict} n${f0(r.normal)} p${f0(r.protan)} d${f0(r.deutan)}`)
  const st = statusRows(d.app).filter((r) => r.verdict !== 'pass').map((r) => `${r.pair} n${f0(r.normal)}`)
  console.log(`\n${d.name}\n  text: ${fails.join('; ') || 'all pass'}\n  cvd: ${cv.join('; ') || 'all pass'}\n  status: ${st.join('; ') || 'all pass'}`)
  if (d.site?.mode === 'light') console.log('  site:', textRows({ ...d.app, ...d.site, action: d.site.cta, 'action-ink': d.site['cta-ink'] }).filter((r) => r.ok !== 'pass').map((r) => `${r.pair} ${r.ok} ${f2(r.wcag)}/${f0(r.apca)}`).join('; ') || 'all pass')
}
