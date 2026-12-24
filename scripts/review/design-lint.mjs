#!/usr/bin/env node
// Design system check (docs/design-system.md), run by `npm run lint`.
// Fails on raw colors, font sizes, font weights, radii, durations and easings in the app's CSS and components: those
// come from src/ui/tokens.css. A line that must keep a raw value says why with a `ds-allow: <reason>` comment on the
// same line.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('../..', import.meta.url).pathname
// Files the design doc lists as kept raw (illustration, dev tools, map-only colors), plus the token sources.
const SKIP = new Set([
  'src/ui/tokens.css',
  'src/ui/colors.ts',
  'src/ui/NoteTool.tsx',
  'src/ui/noteTool.ts',
  'src/ui/lapScene.ts',
  'src/ui/lapVideo.ts',
])
// Rules in these files whose selector starts this way are dev tools, kept raw (docs/design-system.md).
const DEV_SELECTORS = { 'src/drive3d/drive3d.css': /^\.(tune|d3-btn|d3-debug)/ }

const COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/
const CSS_RULES = [
  [COLOR, 'raw color: use a token from tokens.css'],
  // Only a token: no px, em or vw, and no min(), max(), clamp() or calc() around a token.
  [/font-size:(?!\s*(?:var\(--text-[\w-]+\)\s*(?:!important\s*)?(?:;|$)|inherit\b))/, 'font-size off the type scale: use var(--text-*) alone'],
  [/font-weight:\s*[0-9]{3}/, 'raw font-weight: use --weight-*'],
  [/border-radius:\s*[0-9.]+px/, 'raw border-radius: use --radius-*'],
  [/cubic-bezier\(|(?:transition|animation)[^;]*(?<![\w-])ease-(?:in|out)(?![\w-])/, 'raw easing: use --ease-*'],
  [/(?:^|[;{\s])font:(?!\s*(?:var\(|inherit\b))/, 'font shorthand with raw values: set font-size and font-weight from tokens'],
  // Elevation only: an inset line or a ring (0 0 0 Npx) is an outline, not a shadow.
  [/box-shadow:(?!\s*(?:var\(--shadow-[\w-]+\)\s*(?:;|$)|none\b|inset\b|0 0 0 ))[^;]*[0-9]px/, 'raw box-shadow: use --shadow-*'],
  [/(?:transition|animation)(?:-duration|-delay)?\s*:[^;]*?(?<![\w-])[0-9]*\.?[0-9]+m?s\b/, 'raw duration: use --dur-* or --stagger'],
]
const TSX_RULES = [
  [/['"`]#[0-9a-fA-F]{3,8}['"`]|['"`](?:rgba?|hsla?)\(/, 'raw color in a component: use a token or colors.ts'],
  [/fontSize:\s*['"]?[0-9]/, 'raw fontSize in a component: use a class or --text-*'],
  [/borderRadius:\s*['"]?[0-9]/, 'raw borderRadius in a component: use --radius-*'],
]

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else yield p
  }
}

const files = [join(root, 'src/index.css'), join(root, 'src/drive3d/drive3d.css'), ...walk(join(root, 'src/ui'))]
const problems = []
for (const f of files) {
  const rel = relative(root, f)
  if (SKIP.has(rel)) continue
  const rules = f.endsWith('.css') ? CSS_RULES : /\.tsx?$/.test(f) ? TSX_RULES : null
  if (!rules) continue
  const lines = readFileSync(f, 'utf8').split('\n')
  const dev = DEV_SELECTORS[rel]
  let selector = ''
  let motion = false // inside a transition or animation that runs over several lines
  lines.forEach((line, i) => {
    // The rule's selector list, gathered across lines; a rule is a dev tool only when every selector in it is.
    if (/^[.#\w:[*]/.test(line) && !line.startsWith(' ')) {
      selector = /,\s*$/.test(selector) ? `${selector} ${line.trim()}` : line.trim()
    }
    const devRule =
      dev &&
      selector &&
      selector
        .replace(/\{\s*$/, '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .every((x) => dev.test(x))
    if (devRule) return
    if (line.includes('ds-allow:')) return
    const code = line.replace(/\/\/.*$|\/\*.*?\*\//g, '')
    const wasMotion = motion
    if (/(?:transition|animation)\s*:/.test(code) && !code.includes(';')) motion = true
    else if (code.includes(';')) motion = false
    if (wasMotion && /(?<![\w-])[0-9]*\.?[0-9]+m?s\b/.test(code))
      problems.push(`${rel}:${i + 1}  raw duration: use --dur-* or --stagger\n    ${line.trim()}`)
    for (const [re, msg] of rules) if (re.test(code)) problems.push(`${rel}:${i + 1}  ${msg}\n    ${line.trim()}`)
  })
}

if (problems.length) {
  console.error(`Design system check: ${problems.length} raw value(s) outside tokens.css (see docs/design-system.md)\n`)
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('Design system check: no raw values outside tokens.css')
