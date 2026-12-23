// Sign-data audit of a whole-borough dataset: how many block faces have signs, how many have a rule the parser
// reads, how often they're swept, and where the gaps are (per neighborhood), plus 1 km tile sizes.
//
//   node scripts/review/borough-audit.mjs <dataset.json> <nta.geojson> <Borough> [--json out.json]
//
// <dataset.json> is a build-data output for a whole borough (the DODGER-194 spike pipeline writes
// data/out-<area>/parkslope.json). <nta.geojson> is NYC Open Data 9nt8-h7nd (2020 Neighborhood Tabulation Areas):
//   curl -L 'https://data.cityofnewyork.us/resource/9nt8-h7nd.geojson?$limit=500' -o nta.geojson
// Read-only: writes nothing unless --json is given.
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const [file, ntaFile, boro] = process.argv.slice(2)
if (!file || !ntaFile || !boro) {
  console.error('usage: node scripts/review/borough-audit.mjs <dataset.json> <nta.geojson> <Borough> [--json out.json]')
  process.exit(1)
}
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null
const ds = JSON.parse(readFileSync(file, 'utf8'))
const nta = JSON.parse(readFileSync(ntaFile, 'utf8'))

const pip = (p, ring) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const areas = nta.features
  .filter((f) => f.properties.boroname === boro)
  .map((f) => ({
    name: f.properties.ntaname,
    cd: f.properties.cdtaname.replace(/ \(.*\)/, ''),
    type: f.properties.ntatype,
    rings: f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p) => p[0]),
  }))
const mid = (f) => {
  const n = ds.segments[f.segment].nodes
  const a = ds.nodes[n[0]], b = ds.nodes[n.at(-1)]
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}
const where = (p) => areas.find((a) => a.rings.some((r) => pip(p, r)))

/**
 * Face classes. "parkable candidates" leave out faces the build already calls not-parking (no signs and plainly a
 * highway ramp, bridge, driveway and so on), so the shares below say how much of the real curb is covered.
 */
const emptyRow = () => ({
  faces: 0, candidates: 0, anySign: 0, cleaning: 0, noRule: 0, zeroSigns: 0, signedNoRule: 0, viable: 0,
  perSide: [0, 0, 0, 0], sweepSum: 0, meter: 0,
})
const rows = new Map()
const row = (k) => rows.get(k) ?? (rows.set(k, emptyRow()), rows.get(k))
const total = emptyRow()
for (const f of ds.blockFaces) {
  const a = where(mid(f))
  const key = a ? `${a.cd}|${a.name}|${a.type}` : 'outside|(outside any NTA)|'
  const hasCleaning = f.rules.some((r) => r.kind === 'cleaning')
  const sweeps = new Set(f.rules.filter((r) => r.kind === 'cleaning').flatMap((r) => r.days.map((d) => d))).size
  for (const r of [row(key), total]) {
    r.faces++
    if (f.disqualified === 'notParking') continue
    r.candidates++
    if (f.signCount > 0) r.anySign++
    if (hasCleaning) {
      r.cleaning++
      r.perSide[Math.min(3, sweeps)]++
      r.sweepSum += sweeps
    }
    if (f.rules.some((r2) => r2.kind === 'meter')) r.meter++
    if (f.disqualified === 'noData') {
      r.noRule++
      if (f.signCount === 0) r.zeroSigns++
      else r.signedNoRule++
    }
    if (!f.disqualified) r.viable++
  }
}

const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0)
const fmt = (r) =>
  `${r.candidates} | ${pct(r.anySign, r.candidates)} | ${pct(r.cleaning, r.candidates)} | ${pct(r.noRule, r.candidates)} (zero signs ${pct(r.zeroSigns, r.candidates)}, signs but no rule ${pct(r.signedNoRule, r.candidates)}) | ${r.cleaning ? (r.sweepSum / r.cleaning).toFixed(2) : '-'} | ${pct(r.perSide[1], r.cleaning)}/${pct(r.perSide[2], r.cleaning)}/${pct(r.perSide[3], r.cleaning)} | ${pct(r.viable, r.candidates)}`
console.log(`## ${boro}: ${ds.blockFaces.length} block faces, ${total.candidates} parkable candidates (not-parking faces left out)`)
console.log('district / neighborhood | candidates | any sign % | cleaning rule % | no rule % | sweep days a week per swept side | swept 1/2/3+ days % | viable %')
const out = []
for (const [k, r] of [...rows].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const [cd, name, type] = k.split('|')
  console.log(`${cd} / ${name}${type && type !== '0' ? ` (NTA type ${type})` : ''} | ${fmt(r)}`)
  out.push({ cd, name, type, ...r })
}
console.log(`ALL | ${fmt(total)}`)

// 1 km tiles by segment midpoint, as the app loads them (global ids, inline node coordinates).
const KX = 111320 * Math.cos((40.67 * Math.PI) / 180), KY = 110540, C = 1000
const tiles = new Map()
for (const sg of ds.segments) {
  const a = ds.nodes[sg.nodes[0]], b = ds.nodes[sg.nodes.at(-1)]
  const k = `${Math.floor((((a[0] + b[0]) / 2) * KX) / C)},${Math.floor((((a[1] + b[1]) / 2) * KY) / C)}`
  if (!tiles.has(k)) tiles.set(k, [])
  tiles.get(k).push(sg.id)
}
const facesBySeg = new Map()
for (const f of ds.blockFaces) facesBySeg.set(f.segment, [...(facesBySeg.get(f.segment) ?? []), f])
const sizes = []
for (const ids of tiles.values()) {
  const segs = ids.map((id) => ({ ...ds.segments[id], coords: ds.segments[id].nodes.map((n) => ds.nodes[n]) }))
  const json = JSON.stringify({ segments: segs, faces: ids.flatMap((id) => facesBySeg.get(id) ?? []) })
  sizes.push(gzipSync(json).length / 1024)
}
sizes.sort((a, b) => a - b)
const q = (p) => Math.round(sizes[Math.floor(p * (sizes.length - 1))])
const tileSummary = {
  tiles: sizes.length, medianKB: q(0.5), p90KB: q(0.9), maxKB: q(1), totalMB: +(sizes.reduce((a, b) => a + b, 0) / 1024).toFixed(1),
}
console.log(`tiles (1 km, gzip): ${JSON.stringify(tileSummary)}; whole file ${(JSON.stringify(ds).length / 1048576).toFixed(1)} MB raw`)
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ boro, total, rows: out, tiles: tileSummary }, null, 1))
