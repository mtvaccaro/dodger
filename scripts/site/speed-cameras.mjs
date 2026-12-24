// The Curb's suspected speed camera story (site/curb/speed-cameras/): reads the camera tiles the app ships
// (public/data/cameras/, made by scripts/build-data/cameras.ts) and the street tiles, and writes
// site/curb/speed-cameras/cameras.json for the page's map, plus prints every number the story quotes. Run after
// `npm run build-cameras`:
//   node --max-old-space-size=8192 scripts/site/speed-cameras.mjs
//
// A site is one block and one direction of travel where DOF camera tickets for school zone speeding (code 36) say a
// camera is, so it is suspected, not confirmed: NYC publishes no list of camera locations.
// cameras.json: { w, h, land: [path], sites: [[x, y, siteIndex into streets, heading, borough]], streets: [name],
//   hot: [[x, y, r, n]], boroughs: { id: [x, y] } }, in SVG units (UNIT metres each), north up.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { readTiles } from '../build-data/tiles.ts'
import { ALL_AREAS } from '../build-data/config.ts'

const DATA = new URL('../../public/data/', import.meta.url)
const OUT = new URL('../../site/curb/speed-cameras/', import.meta.url)
const cov = JSON.parse(readFileSync(new URL('coverage.json', DATA), 'utf8'))
const all = cov.cameras.flatMap((e) => JSON.parse(readFileSync(new URL(`cameras/${e.file}`, DATA), 'utf8')).sites)
const ds = readTiles()

// Flat metres around New York's latitude: plenty for a city-sized map and for distances under a few km.
const KX = 84_300, KY = 110_540
const UNIT = 50 // metres per SVG unit
const dist = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)
const MI = 1609.34

const inRing = (p, r) => {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
const ringArea = (r) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * KX * (r[i][1] * KY) - r[i][0] * KX * (r[j][1] * KY)
  return Math.abs(a / 2)
}
const NAME = { brooklyn: 'Brooklyn', queens: 'Queens', manhattan: 'Manhattan', bronx: 'Bronx', 'staten-island': 'Staten Island' }

// Each block side carries its borough; a block with none (a few on borough lines or bridges) goes by the land ring.
const boroughOfSeg = new Map()
for (const f of ds.blockFaces) if (f?.borough) boroughOfSeg.set(f.segment, f.borough)
const boroughAt = (p) => ALL_AREAS.find((a) => a.rings.some((r) => inRing(p, r)))?.id ?? null

const bearing = (p, q) => ((Math.atan2((q[0] - p[0]) * KX, (q[1] - p[1]) * KY) * 180) / Math.PI + 360) % 360
const compass = (deg) => ['northbound', 'eastbound', 'southbound', 'westbound'][Math.round(deg / 90) % 4]

const speed = all
  .filter((s) => s.kind === 'speed')
  .map((s) => {
    const sg = ds.segments[s.seg]
    const pts = sg.nodes.map((n) => ds.nodes[n])
    const a = pts[Math.floor((pts.length - 1) / 2)], b = pts[Math.ceil((pts.length - 1) / 2)]
    const p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const along = bearing(pts[0], pts.at(-1))
    const heading = s.dir === 0 ? 'both ways' : compass(s.dir === 1 ? along : (along + 180) % 360)
    return { seg: s.seg, p, name: sg.name || 'Unnamed street', heading, borough: boroughOfSeg.get(s.seg) ?? boroughAt(p) }
  })
// A few ticket locations match a same-named street just outside the city (3rd Street in Pelham, say): left out.
const sites = speed.filter((s) => s.borough)
for (const s of speed.filter((s) => !s.borough)) console.log(`left out, outside the five boroughs: ${s.name} at ${s.p.map((v) => v.toFixed(4))}`)
const red = all.filter((s) => s.kind === 'redLight').length

// ---- numbers for the story ----
const log = (...a) => console.log(...a)
log(`suspected speed camera sites: ${sites.length} (of ${speed.length} in the tiles) on ${new Set(sites.map((s) => s.seg)).size} blocks; red light sites: ${red}`)
log(`tickets dataset ${cov.camerasFrom?.tickets}, built ${cov.camerasFrom?.builtAt}`)

// By borough, per square mile of land (DCP borough boundaries, the build's rings).
const areaMi = Object.fromEntries(ALL_AREAS.map((a) => [a.id, a.rings.reduce((s, r) => s + ringArea(r), 0) / MI / MI]))
const byBorough = {}
for (const s of sites) byBorough[s.borough] = (byBorough[s.borough] ?? 0) + 1
log('\nby borough: sites, land sq mi, sites per sq mi')
for (const [b, n] of Object.entries(byBorough).sort((x, y) => y[1] - x[1]))
  log(`  ${b}: ${n}, ${areaMi[b]?.toFixed(1)}, ${areaMi[b] ? (n / areaMi[b]).toFixed(1) : '-'}`)

// Corridors: sites per street name within a borough, and the same name across boroughs.
const count = (keyOf) => {
  const m = new Map()
  for (const s of sites) m.set(keyOf(s), (m.get(keyOf(s)) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
}
const corridors = count((s) => `${NAME[s.borough] ?? s.borough}|${s.name}`)
log('\ntop corridors (street within a borough):')
for (const [k, n] of corridors.slice(0, 15)) log(`  ${n} ${k}`)
log(`  ${corridors.length} streets with at least one site; ${corridors.filter((c) => c[1] === 1).length} have exactly one`)
log('\ntop street names across boroughs:')
for (const [k, n] of count((s) => s.name).slice(0, 6)) {
  const parts = corridors.filter(([c]) => c.endsWith(`|${k}`)).map(([c, m]) => `${c.split('|')[0]} ${m}`)
  log(`  ${n} ${k} (${parts.join(', ')})`)
}

// Busiest single stretch: the most sites of one street within a mile-long window (half a mile either side of a site).
let best = null
for (const [k] of corridors) {
  const list = sites.filter((s) => `${NAME[s.borough] ?? s.borough}|${s.name}` === k)
  for (const s of list) {
    const n = list.filter((t) => dist(s.p, t.p) <= MI / 2).length
    if (!best || n > best.n) best = { k, n, p: s.p, list: list.filter((t) => dist(s.p, t.p) <= MI / 2) }
  }
}
log(`\nbusiest one-mile stretch: ${best.n} sites on ${best.k} around ${best.p.map((v) => v.toFixed(4))}`)
for (const s of best.list) log(`    ${s.heading} at ${s.p.map((v) => v.toFixed(4))}`)

// Hotspots: circles with a half-mile radius (0.79 sq mi) centred on a site, ranked by sites inside, no two overlapping.
const R = MI / 2
const scored = sites.map((s) => ({ s, inside: sites.filter((t) => dist(s.p, t.p) <= R) })).sort((a, b) => b.inside.length - a.inside.length)
const hot = []
for (const x of scored) {
  if (hot.every((h) => dist(h.s.p, x.s.p) > 2 * R)) hot.push(x)
  if (hot.length === 10) break
}
log('\nhotspots (sites within half a mile):')
hot.forEach((h, i) => {
  const names = {}
  for (const t of h.inside) names[t.name] = (names[t.name] ?? 0) + 1
  const top = Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, c]) => `${n} ${c}`).join(', ')
  log(`  ${i + 1}. ${h.inside.length} in ${h.s.borough} at ${h.s.p[1].toFixed(4)},${h.s.p[0].toFixed(4)}: ${top}`)
})
for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) log(`  hotspots ${i + 1} and ${j + 1}: ${(dist(hot[i].s.p, hot[j].s.p) / MI).toFixed(1)} mi apart`)
const cityAvg = sites.length / Object.values(areaMi).reduce((a, b) => a + b, 0)
log(`  citywide average: ${cityAvg.toFixed(1)} per sq mi, ${(cityAvg * Math.PI * (R / MI) ** 2).toFixed(1)} per half-mile circle`)

// Manhattan's south: sites below 59th Street (Central Park South's latitude, about 40.7644 on the West Side).
const man = sites.filter((s) => s.borough === 'manhattan')
log(`\nManhattan: ${man.length}; south of 59th St line (lat < 40.7644): ${man.filter((s) => s.p[1] < 40.7644).length}; south of 14th St line (lat < 40.7370): ${man.filter((s) => s.p[1] < 40.737).length}`)

// ---- the map ----
const lon0 = -74.26, lat1 = 40.92
const X = (lon) => ((lon - lon0) * KX) / UNIT
const Y = (lat) => ((lat1 - lat) * KY) / UNIT
const r1 = (v) => Math.round(v * 10) / 10

// Douglas-Peucker on screen units, so the outlines stay small.
const simplify = (pts, tol) => {
  if (pts.length < 3) return pts
  const [a, b] = [pts[0], pts.at(-1)]
  let far = 0, at = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1
    const d = Math.abs(dy * px - dx * py + b[0] * a[1] - b[1] * a[0]) / L
    if (d > far) { far = d; at = i }
  }
  if (far <= tol) return [a, b]
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)]
}
const land = ALL_AREAS.flatMap((a) =>
  a.rings
    .map((r) => {
      // Rings can close on their first point, which would leave the simplifier no line to measure from: halve them.
      const pts = r.map(([lon, lat]) => [X(lon), Y(lat)])
      const m = Math.floor(pts.length / 2)
      return [...simplify(pts.slice(0, m + 1), 0.6).slice(0, -1), ...simplify(pts.slice(m), 0.6)]
    })
    .filter((r) => r.length > 3)
    .map((r) => 'M' + r.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L') + 'Z'),
)
let maxX = 0, maxY = 0
for (const a of ALL_AREAS) for (const r of a.rings) for (const [lon, lat] of r) { maxX = Math.max(maxX, X(lon)); maxY = Math.max(maxY, Y(lat)) }

const streets = [...new Set(sites.map((s) => s.name))]
const BORO = ['brooklyn', 'queens', 'manhattan', 'bronx', 'staten-island']
const out = {
  w: Math.ceil(maxX + 4),
  h: Math.ceil(maxY + 4),
  land,
  streets,
  sites: sites.map((s) => [r1(X(s.p[0])), r1(Y(s.p[1])), streets.indexOf(s.name), s.heading, BORO.indexOf(s.borough)]),
  hot: hot.slice(0, 5).map((h) => [r1(X(h.s.p[0])), r1(Y(h.s.p[1])), r1(R / UNIT), h.inside.length]),
}
mkdirSync(OUT, { recursive: true })
writeFileSync(new URL('cameras.json', OUT), JSON.stringify(out))
log(`\nwrote site/curb/speed-cameras/cameras.json: ${out.w}x${out.h}, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`)
