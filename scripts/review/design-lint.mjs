#!/usr/bin/env node
// Design system check (docs/design-system.md), run by `npm run lint`.
// Fails on raw colors, font sizes, font weights and radii in the app's CSS and components: those come from
// src/ui/tokens.css. A line that must keep a raw value says why with a `ds-allow: <reason>` comment on the same line.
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
  'src/ui/ZoneEditor.tsx',
])

const COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/
const CSS_RULES = [
  [COLOR, 'raw color: use a token from tokens.css'],
  [/font-size:\s*[0-9.]+(?:px|rem|em)/, 'raw font-size: use --text-*'],
  [/font-weight:\s*[0-9]{3}/, 'raw font-weight: use --weight-*'],
  [/border-radius:\s*[0-9.]+px/, 'raw border-radius: use --radius-*'],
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

const files = [join(root, 'src/index.css'), ...walk(join(root, 'src/ui'))]
const problems = []
for (const f of files) {
  const rel = relative(root, f)
  if (SKIP.has(rel)) continue
  const rules = f.endsWith('.css') ? CSS_RULES : /\.tsx?$/.test(f) ? TSX_RULES : null
  if (!rules) continue
  const lines = readFileSync(f, 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (line.includes('ds-allow:')) return
    const code = line.replace(/\/\/.*$|\/\*.*?\*\//g, '')
    for (const [re, msg] of rules) if (re.test(code)) problems.push(`${rel}:${i + 1}  ${msg}\n    ${line.trim()}`)
  })
}

if (problems.length) {
  console.error(`Design system check: ${problems.length} raw value(s) outside tokens.css (see docs/design-system.md)\n`)
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('Design system check: no raw values outside tokens.css')
