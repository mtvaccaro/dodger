// Traffic coverage test (DODGER-55), step 2: how much of Brooklyn's drivable streets the collected tiles cover.
//
//   node scripts/traffic-coverage/report.ts <provider>
//
// Streets: OSM primary to living_street ways inside Brooklyn (the classes the Park Slope dataset drives), sampled
// every 20 m. A sample is covered in a round when a traffic line passes within one 20 m grid cell of it.
// Writes report.md, neighborhoods.csv and watch.csv next to the rounds.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import {
  DATA_DIR,
  WATCH_STREETS,
  bboxOf,
  brooklyn,
  cachedJson,
  inAny,
  inPolygon,
  neighborhoods,
  tileToLngLat,
  toMeters,
  type LngLat,
} from './common.ts'

const provider = process.argv[2] ?? 'dryrun'
const CELL_M = 20
const STEP_M = 20

const roundsDir = join(DATA_DIR, 'rounds', provider)
const files = readdirSync(roundsDir)
  .filter((f) => f.endsWith('.json.gz'))
  .sort()
if (!files.length) throw new Error(`no rounds in ${roundsDir}`)

// ---- streets --------------------------------------------------------------
const polys = await brooklyn()
const { w, s, e, n } = bboxOf(polys)
type Osm = {
  elements: (
    | { type: 'node'; id: number; lon: number; lat: number }
    | { type: 'way'; id: number; nodes: number[]; tags?: Record<string, string> }
  )[]
}
const query = `[out:json][timeout:180];way["highway"~"^(primary|secondary|tertiary|residential|unclassified|living_street)$"](${s},${w},${n},${e});(._;>;);out;`
const osm = await cachedJson<Osm>('brooklyn-streets.json', 'https://overpass-api.de/api/interpreter', {
  method: 'POST',
  body: new URLSearchParams({ data: query }),
})
const nodes = new Map<number, LngLat>()
for (const el of osm.elements) if (el.type === 'node') nodes.set(el.id, [el.lon, el.lat])

const ntas = await neighborhoods()
const cellKey = (x: number, y: number) => Math.floor(x / CELL_M) * 1_000_003 + Math.floor(y / CELL_M)

type Sample = { cells: number[]; nta: number; watch: number }
const samples: Sample[] = []
for (const el of osm.elements) {
  if (el.type !== 'way') continue
  const pts = el.nodes.map((id) => nodes.get(id)).filter((p): p is LngLat => !!p)
  if (pts.length < 2) continue
  const mid = pts[Math.floor(pts.length / 2)]
  if (!inAny(mid, polys)) continue
  const nta = ntas.findIndex(
    (t) =>
      mid[0] >= t.box.w &&
      mid[0] <= t.box.e &&
      mid[1] >= t.box.s &&
      mid[1] <= t.box.n &&
      t.polys.some((p) => inPolygon(mid, p)),
  )
  const watch = WATCH_STREETS.indexOf(el.tags?.name ?? '')
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = toMeters(pts[i - 1])
    const [bx, by] = toMeters(pts[i])
    const len = Math.hypot(bx - ax, by - ay)
    for (let d = 0; d < len; d += STEP_M) {
      const x = ax + ((bx - ax) * d) / len
      const y = ay + ((by - ay) * d) / len
      const cells: number[] = []
      for (const dx of [-CELL_M, 0, CELL_M]) for (const dy of [-CELL_M, 0, CELL_M]) cells.push(cellKey(x + dx, y + dy))
      samples.push({ cells, nta, watch })
    }
  }
}
console.log(
  `${samples.length} street samples (${((samples.length * STEP_M) / 1000).toFixed(0)} km), ${files.length} rounds`,
)

// ---- rounds ---------------------------------------------------------------
const everData = new Uint8Array(samples.length)
const everHeavy = new Uint8Array(samples.length)
const roundsWithData = new Uint16Array(samples.length)
const watchRows: string[] = ['round,street,samples,with_data,heavy_or_severe']

for (const file of files) {
  const round = JSON.parse(gunzipSync(readFileSync(join(roundsDir, file))).toString()) as {
    at: string
    tiles: Record<string, [[number, number], ...number[][]][]>
  }
  const grid = new Map<number, number>()
  for (const [key, rows] of Object.entries(round.tiles)) {
    const [z, tx, ty] = key.split('/').map(Number)
    for (const [[level, extent], ...lines] of rows) {
      for (const flat of lines) {
        let prev: [number, number] | null = null
        for (let i = 0; i + 1 < flat.length; i += 2) {
          const p = toMeters(tileToLngLat(tx + flat[i] / extent, ty + flat[i + 1] / extent, z))
          // Densify so a long straight segment marks every cell it crosses.
          if (prev) {
            const len = Math.hypot(p[0] - prev[0], p[1] - prev[1])
            for (let d = CELL_M / 2; d < len; d += CELL_M / 2) {
              const k = cellKey(prev[0] + ((p[0] - prev[0]) * d) / len, prev[1] + ((p[1] - prev[1]) * d) / len)
              grid.set(k, Math.max(grid.get(k) ?? 0, level + 1))
            }
          }
          const k = cellKey(p[0], p[1])
          grid.set(k, Math.max(grid.get(k) ?? 0, level + 1))
          prev = p
        }
      }
    }
  }
  const watch = WATCH_STREETS.map(() => ({ n: 0, data: 0, heavy: 0 }))
  for (let i = 0; i < samples.length; i++) {
    let best = 0
    for (const c of samples[i].cells) best = Math.max(best, grid.get(c) ?? 0)
    if (best > 0) {
      everData[i] = 1
      roundsWithData[i]++
      if (best - 1 >= 3) everHeavy[i] = 1
    }
    const wi = samples[i].watch
    if (wi >= 0) {
      watch[wi].n++
      if (best > 0) watch[wi].data++
      if (best - 1 >= 3) watch[wi].heavy++
    }
  }
  watch.forEach((v, wi) => watchRows.push(`${round.at},${WATCH_STREETS[wi]},${v.n},${v.data},${v.heavy}`))
}

// ---- summary --------------------------------------------------------------
type Acc = { n: number; ever: number; half: number; heavy: number }
const acc = new Map<number, Acc>()
const total: Acc = { n: 0, ever: 0, half: 0, heavy: 0 }
for (let i = 0; i < samples.length; i++) {
  const a = acc.get(samples[i].nta) ?? { n: 0, ever: 0, half: 0, heavy: 0 }
  for (const t of [a, total]) {
    t.n++
    t.ever += everData[i]
    t.half += roundsWithData[i] * 2 >= files.length ? 1 : 0
    t.heavy += everHeavy[i]
  }
  acc.set(samples[i].nta, a)
}
const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(0) : '0')
const rows = [...acc.entries()]
  .map(([i, a]) => ({ name: i >= 0 ? ntas[i].name : '(outside NTAs)', km: (a.n * STEP_M) / 1000, ...a }))
  .sort((a, b) => a.ever / a.n - b.ever / b.n)
const csv = ['neighborhood,km,pct_ever_data,pct_data_half_of_rounds,pct_ever_heavy']
for (const r of rows)
  csv.push(`"${r.name}",${r.km.toFixed(1)},${pct(r.ever, r.n)},${pct(r.half, r.n)},${pct(r.heavy, r.n)}`)
writeFileSync(join(DATA_DIR, `${provider}-neighborhoods.csv`), csv.join('\n'))
writeFileSync(join(DATA_DIR, `${provider}-watch.csv`), watchRows.join('\n'))
const md = [
  `# Traffic coverage: ${provider}`,
  '',
  `${files.length} rounds, ${files[0].slice(0, 16)} to ${files.at(-1)!.slice(0, 16)}. ${((total.n * STEP_M) / 1000).toFixed(0)} km of drivable streets.`,
  '',
  `Brooklyn: ${pct(total.ever, total.n)}% of street length ever had traffic data, ${pct(total.half, total.n)}% had it in at least half the rounds, ${pct(total.heavy, total.n)}% was ever heavy or severe.`,
  '',
  '| Neighborhood | km | Ever data | Data in half of rounds | Ever heavy/severe |',
  '| --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) => `| ${r.name} | ${r.km.toFixed(0)} | ${pct(r.ever, r.n)}% | ${pct(r.half, r.n)}% | ${pct(r.heavy, r.n)}% |`,
  ),
  '',
  `Watched streets round by round: ${provider}-watch.csv.`,
].join('\n')
writeFileSync(join(DATA_DIR, `${provider}-report.md`), md)
console.log(md.split('\n').slice(0, 6).join('\n'))
console.log(`wrote ${provider}-report.md, ${provider}-neighborhoods.csv, ${provider}-watch.csv in ${DATA_DIR}`)
