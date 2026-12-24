import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import type { LngLat } from '../../src/engine/geo.ts'
import { withHoles, type Coverage } from '../../src/engine/tiles.ts'
import type { Dataset } from '../../src/engine/types.ts'
import { compile, halfway } from './compile.ts'
import { AREAS, FIRST_AREA, NEIGHBORHOODS, OUT_FILE, PARK_SLOPE, SCENE_FILE, TILES_DIR } from './config.ts'
import { areaIndex, pointInPolygon } from './geo.ts'
import { indexPrevious, movedFaces } from './stableIds.ts'
import { readTiles, writeTiles } from './tiles.ts'
import { fetchAll } from './fetch.ts'
import { writeCameras } from './cameras.ts'

const refresh = process.argv.includes('--refresh')
const raw = await fetchAll(refresh)
console.log(
  `raw: signs ${raw.signs.length}, hydrants ${raw.hydrants.length}, trees ${raw.trees.length}, pluto ${raw.pluto.length}, citibike ${raw.citibike.length}, osm ${raw.osm.length}`,
)

// Segment and node numbers carry over from the last build (stableIds.ts): the tiles in public/data that this build
// replaces, or DODGER_PREVIOUS (a whole-dataset file, or a folder holding coverage.json and tiles/).
// --renumber starts over from 0, which moves every spot and route saved on a phone; don't, once anyone uses the data.
const previousFrom = process.env.DODGER_PREVIOUS ?? fileURLToPath(TILES_DIR)
const previousDs = process.argv.includes('--renumber')
  ? null
  : previousFrom.endsWith('.json')
    ? withHoles(JSON.parse(readFileSync(previousFrom, 'utf8')) as Dataset)
    : existsSync(join(previousFrom, 'coverage.json'))
      ? readTiles({ dir: previousFrom })
      : null
const previous = previousDs && indexPrevious(previousDs)
const earlierMoved: Record<string, string> =
  previousDs && !previousFrom.endsWith('.json')
    ? ((JSON.parse(readFileSync(join(previousFrom, 'coverage.json'), 'utf8')) as Coverage).moved ?? {})
    : {}
const { dataset, scene, stats, numbering } = compile(raw, previous)
console.log(
  previous
    ? `segment numbers from ${previousFrom}: ${numbering.kept} kept (${numbering.near} by a near match, ${numbering.turned} turned to their old direction), ${numbering.added} new, ${numbering.dropped} gone`
    : 'segment numbers: new (no previous build)',
)
const json = JSON.stringify(dataset)
mkdirSync(fileURLToPath(new URL('.', OUT_FILE)), { recursive: true })
writeFileSync(fileURLToPath(OUT_FILE), json)

const faces = dataset.blockFaces
const count = (f: (b: (typeof faces)[number]) => boolean) => faces.filter(f).length
const reasons: Record<string, number> = {}
for (const b of faces) if (b.disqualified) reasons[b.disqualified] = (reasons[b.disqualified] ?? 0) + 1

console.log(
  `signs in boundary ${stats.signsInside}, snapped ${stats.signsSnapped}, unparsed ${stats.signsUnparsed} (${stats.signsNoText} with no words on file)`,
)
console.log(`segments ${dataset.segments.filter(Boolean).length} (numbered to ${dataset.segments.length}), nodes ${dataset.nodes.length}`)
console.log(
  `block-faces ${faces.length}, viable ${count((b) => !b.disqualified)}, disqualified ${JSON.stringify(reasons)}`,
)
console.log(`hydrants matched ${faces.reduce((n, b) => n + b.hydrants, 0)}`)
for (const [text, n] of [...stats.unparsed].sort((a, b) => b[1] - a[1])) console.log(`  unparsed x${n}: ${text}`)
console.log('signs on faces with no time-based rule (marked noData), most common:')
for (const [text, n] of [...stats.noRuleTexts].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  x${n}: ${text}`)

// Per borough: block sides, how many can be offered, and the ones with no sweeping rule on file, which the app must
// never fill in with a guess: noData sides by why (noRules), and offered sides whose rules include no street cleaning.
console.log('\nborough      faces   viable  noData (noSigns / unreadable / noTimedRule)  viable, no sweeping rule')
for (const a of AREAS) {
  const fs = faces.filter((b) => b.borough === a.id)
  const nd = fs.filter((b) => b.disqualified === 'noData')
  const viable = fs.filter((b) => !b.disqualified)
  const pct = (n: number) => `${n} (${fs.length ? Math.round((n / fs.length) * 100) : 0}%)`
  const kinds = ['noSigns', 'unreadable', 'noTimedRule'].map((k) => nd.filter((b) => b.noRules === k).length).join(' / ')
  console.log(
    `${a.id.padEnd(10)} ${String(fs.length).padStart(7)} ${pct(viable.length).padStart(13)} ${pct(nd.length).padStart(12)} (${kinds})  ${viable.filter((b) => !b.rules.some((r) => r.kind === 'cleaning')).length}`,
  )
}

// Per-neighborhood report: how much of each area the sign parser and snapping cover. Park Slope and its neighbors by
// name, everything else by borough.
const boroughAreas = AREAS.map((a) => ({ id: a.id, area: areaIndex(a.rings) }))
const REST = AREAS.map((a) => `Rest of ${a.id}`)
const hood = (p: LngLat) => {
  if (pointInPolygon(p, PARK_SLOPE)) return 'Park Slope'
  if (!pointInPolygon(p, FIRST_AREA)) return `Rest of ${boroughAreas.find((b) => b.area.contains(p))?.id ?? 'brooklyn'}`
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
  notParking: number
  texts: Map<string, number>
}
const rows = new Map<string, Row>()
const row = (k: string) => {
  let r = rows.get(k)
  if (!r)
    rows.set(
      k,
      (r = { signs: 0, snapped: 0, unsnapped: 0, unparsed: 0, faces: 0, viable: 0, noData: 0, notParking: 0, texts: new Map() }),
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
  if (b.disqualified === 'notParking') r.notParking++
}
console.log('\nneighborhood        signs  snapped  unsnapped  unparsed  faces  viable  noData  notParking')
for (const name of ['Park Slope', ...NEIGHBORHOODS.map((n) => n.name), ...REST]) {
  const r = rows.get(name)
  if (!r) continue
  const pct = (n: number, d: number) => `${n} (${d ? Math.round((n / d) * 100) : 0}%)`
  console.log(
    `${name.padEnd(18)} ${String(r.signs).padStart(6)} ${pct(r.snapped, r.signs).padStart(11)} ${String(r.unsnapped).padStart(9)} ${String(r.unparsed).padStart(9)} ${String(r.faces).padStart(6)} ${pct(r.viable, r.faces).padStart(11)} ${pct(r.noData, r.faces).padStart(10)} ${pct(r.notParking, r.faces).padStart(11)}`,
  )
  const top = [...r.texts].sort((a, b) => b[1] - a[1]).slice(0, 3)
  for (const [text, n] of top) console.log(`    x${n} ${text}`)
}

// Faces with no usable rule, by neighborhood: no signs at all, a sign we can't read, or only partial anytime zones.
// Of the zero-sign ones, which are offered as unsigned curbs (parkable) and why the rest aren't.
const noSign = new Map<string, Map<string, number>>()
const faceById = new Map(faces.map((b) => [b.id, b]))
for (const f of stats.noSign) {
  const b = faceById.get(f.id)!
  const name = hood(halfway(dataset.segments[b.segment].nodes.map((i) => dataset.nodes[i])))
  const m = noSign.get(name) ?? new Map<string, number>()
  noSign.set(name, m)
  const bump = (k: string) => m.set(k, (m.get(k) ?? 0) + 1)
  bump('noData')
  bump(f.kind)
  if (f.kind === 'zero') bump(f.exclude ?? 'parkable')
}
const cols = ['noData', 'zero', 'unparsed', 'anytimeOnly', 'parkable', 'snapping', 'median', 'arterial', 'noFrontage', 'structure', 'osmNoParking', 'short']
console.log(`\n${'no sign data'.padEnd(18)} ${cols.map((c) => c.padStart(Math.max(6, c.length))).join(' ')}`)
const total = new Map<string, number>()
for (const name of ['Park Slope', ...NEIGHBORHOODS.map((n) => n.name), ...REST]) {
  const m = noSign.get(name)
  if (!m) continue
  for (const [k, v] of m) total.set(k, (total.get(k) ?? 0) + v)
  console.log(`${name.padEnd(18)} ${cols.map((c) => String(m.get(c) ?? 0).padStart(Math.max(6, c.length))).join(' ')}`)
}
console.log(`${'all'.padEnd(18)} ${cols.map((c) => String(total.get(c) ?? 0).padStart(Math.max(6, c.length))).join(' ')}`)

console.log('')
console.log(
  `wrote ${OUT_FILE.pathname}: ${(json.length / 1024).toFixed(0)} KB, ${(gzipSync(json).length / 1024).toFixed(0)} KB gzipped`,
)
const sceneJson = JSON.stringify(scene)
writeFileSync(fileURLToPath(SCENE_FILE), sceneJson)
console.log(
  `wrote ${SCENE_FILE.pathname}: ${scene.lots.length} buildings, ${scene.hydrants.length} hydrants, ${scene.trees.length} trees, ${scene.zones.length} zones, ${(gzipSync(sceneJson).length / 1024).toFixed(0)} KB gzipped`,
)

const moved = previousDs ? movedFaces(previousDs, dataset, earlierMoved) : {}
console.log(`block sides moved to a new number: ${Object.keys(moved).length - Object.keys(earlierMoved).length} new, ${Object.keys(moved).length} in all`)
const cov = writeTiles(dataset, fileURLToPath(TILES_DIR), scene, moved)
console.log(`coverage: ${cov.tiles.length} tiles, ${cov.segmentCount} segment numbers, ${cov.nodeCount} node numbers`)

// Suspected camera sites go with these segment numbers, so they're built again after the streets (cameras.ts).
await writeCameras(dataset, fileURLToPath(TILES_DIR), refresh)
