import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import type { LngLat } from '../../src/engine/geo.ts'
import { compile, halfway } from './compile.ts'
import { NEIGHBORHOODS, OUT_FILE, PARK_SLOPE, SCENE_FILE } from './config.ts'
import { pointInPolygon } from './geo.ts'
import { fetchAll } from './fetch.ts'

const refresh = process.argv.includes('--refresh')
const raw = await fetchAll(refresh)
console.log(
  `raw: signs ${raw.signs.length}, hydrants ${raw.hydrants.length}, trees ${raw.trees.length}, pluto ${raw.pluto.length}, citibike ${raw.citibike.length}, osm ${raw.osm.length}`,
)

const { dataset, scene, stats } = compile(raw)
const json = JSON.stringify(dataset)
writeFileSync(fileURLToPath(OUT_FILE), json)

const faces = dataset.blockFaces
const count = (f: (b: (typeof faces)[number]) => boolean) => faces.filter(f).length
const reasons: Record<string, number> = {}
for (const b of faces) if (b.disqualified) reasons[b.disqualified] = (reasons[b.disqualified] ?? 0) + 1

console.log(`signs in boundary ${stats.signsInside}, snapped ${stats.signsSnapped}, unparsed ${stats.signsUnparsed}`)
console.log(`segments ${dataset.segments.length}, nodes ${dataset.nodes.length}`)
console.log(
  `block-faces ${faces.length}, viable ${count((b) => !b.disqualified)}, disqualified ${JSON.stringify(reasons)}`,
)
console.log(`hydrants matched ${faces.reduce((n, b) => n + b.hydrants, 0)}`)
for (const [text, n] of [...stats.unparsed].sort((a, b) => b[1] - a[1])) console.log(`  unparsed x${n}: ${text}`)
console.log('signs on faces with no time-based rule (marked noData), most common:')
for (const [text, n] of [...stats.noRuleTexts].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  x${n}: ${text}`)

// Per-neighborhood report: how much of each area the sign parser and snapping cover.
const hood = (p: LngLat) => {
  if (pointInPolygon(p, PARK_SLOPE)) return 'Park Slope'
  const d = (q: LngLat) => Math.hypot((q[0] - p[0]) * 0.76, q[1] - p[1])
  return NEIGHBORHOODS.reduce((a, b) => (d(b.at) < d(a.at) ? b : a)).name
}
type Row = {
  signs: number
  snapped: number
  unsnapped: number
  unparsed: number
  faces: number
  viable: number
  noData: number
  texts: Map<string, number>
}
const rows = new Map<string, Row>()
const row = (k: string) => {
  let r = rows.get(k)
  if (!r)
    rows.set(
      k,
      (r = { signs: 0, snapped: 0, unsnapped: 0, unparsed: 0, faces: 0, viable: 0, noData: 0, texts: new Map() }),
    )
  return r
}
for (const sg of stats.signs) {
  const r = row(hood(sg.at))
  r.signs++
  if (sg.status === 'snapped') r.snapped++
  if (sg.status === 'unsnapped') r.unsnapped++
  if (sg.status === 'unparsed') {
    r.unparsed++
    r.texts.set(sg.text, (r.texts.get(sg.text) ?? 0) + 1)
  }
}
for (const b of faces) {
  const r = row(hood(halfway(dataset.segments[b.segment].nodes.map((i) => dataset.nodes[i]))))
  r.faces++
  if (!b.disqualified) r.viable++
  if (b.disqualified === 'noData') r.noData++
}
console.log('\nneighborhood        signs  snapped  unsnapped  unparsed  faces  viable  noData')
for (const name of ['Park Slope', ...NEIGHBORHOODS.map((n) => n.name)]) {
  const r = rows.get(name)
  if (!r) continue
  const pct = (n: number, d: number) => `${n} (${d ? Math.round((n / d) * 100) : 0}%)`
  console.log(
    `${name.padEnd(18)} ${String(r.signs).padStart(6)} ${pct(r.snapped, r.signs).padStart(11)} ${String(r.unsnapped).padStart(9)} ${String(r.unparsed).padStart(9)} ${String(r.faces).padStart(6)} ${pct(r.viable, r.faces).padStart(11)} ${pct(r.noData, r.faces).padStart(10)}`,
  )
  const top = [...r.texts].sort((a, b) => b[1] - a[1]).slice(0, 3)
  for (const [text, n] of top) console.log(`    x${n} ${text}`)
}
console.log('')
console.log(
  `wrote ${OUT_FILE.pathname}: ${(json.length / 1024).toFixed(0)} KB, ${(gzipSync(json).length / 1024).toFixed(0)} KB gzipped`,
)
const sceneJson = JSON.stringify(scene)
writeFileSync(fileURLToPath(SCENE_FILE), sceneJson)
console.log(
  `wrote ${SCENE_FILE.pathname}: ${scene.lots.length} buildings, ${scene.hydrants.length} hydrants, ${scene.trees.length} trees, ${scene.zones.length} zones, ${(gzipSync(sceneJson).length / 1024).toFixed(0)} KB gzipped`,
)
