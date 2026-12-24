// The Curb's suspected speed camera story (site/curb/speed-cameras/): reads the camera tiles the app ships
// (public/data/cameras/, made by scripts/build-data/cameras.ts) and the street tiles, and writes
// site/curb/speed-cameras/cameras.json for the page's map, plus prints every number the story quotes. Run after
// `npm run build-cameras`:
//   node --max-old-space-size=8192 scripts/site/speed-cameras.mjs
//
// A site is one block and one direction of travel where DOF camera tickets for school zone speeding (code 36) say a
// camera is, so it is suspected, not confirmed: NYC publishes no list of camera locations.
// cameras.json: { w, h, land: [path], streets: [name], heads: [heading], sites: [[x, y, street, heading, borough]],
//   hot: [[x, y, r, n, labels]] }, in SVG units (UNIT metres each), north up. Borough is an index into BORO below.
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

// By borough, per square mile of land. Land areas from NYC DCP borough boundaries (gthc-hcne, shoreline clipped),
// in square miles: the build's own rings include water inside the city limit and run high.
const areaMi = { brooklyn: 69.39, manhattan: 22.84, bronx: 42.58, queens: 109.10, 'staten-island': 58.24 }
const cityMi = 302.2
const byBorough = {}
for (const s of sites) byBorough[s.borough] = (byBorough[s.borough] ?? 0) + 1
log('\nby borough: sites, land sq mi (DCP), sites per sq mi')
for (const [b, n] of Object.entries(byBorough).sort((x, y) => y[1] / areaMi[y[0]] - x[1] / areaMi[x[0]]))
  log(`  ${b}: ${n}, ${areaMi[b]}, ${(n / areaMi[b]).toFixed(1)}`)
const cityAvg = sites.length / cityMi
log(`  city: ${sites.length}, ${cityMi}, ${cityAvg.toFixed(1)}`)

// Corridors: sites per street name within a borough, and the same name across boroughs.
const count = (keyOf) => {
  const m = new Map()
  for (const s of sites) m.set(keyOf(s), (m.get(keyOf(s)) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
}
const corridors = count((s) => `${NAME[s.borough] ?? s.borough}|${s.name}`)

// A street's length within a borough, from the street tiles: walk every segment with that name in 5 m steps and keep
// a point only if no kept point is within 80 m. Kept points end up about 82 m apart along the street, and the other
// half of a divided road (or a service road) falls within 80 m of the first, so it counts once. Checked against
// published lengths: Hylan Boulevard 14.1 (about 14), Queens Boulevard 7.8 (7.5), Broadway in Manhattan 13.4 (13).
const segBorough = (i, sg) => boroughOfSeg.get(i) ?? boroughAt(ds.nodes[sg.nodes[Math.floor(sg.nodes.length / 2)]])
const SPACE = 80
const streetMiles = (borough, name) => {
  const cell = new Map()
  let kept = 0
  const cellOf = (p) => [Math.floor((p[0] * KX) / SPACE), Math.floor((p[1] * KY) / SPACE)]
  const near = (p) => {
    const [cx, cy] = cellOf(p)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const q of cell.get(`${cx + dx},${cy + dy}`) ?? []) if (dist(p, q) < SPACE) return true
    return false
  }
  // Walk the segments in order along the street (by their middle's place on the street's main axis), so a kept point
  // at the end of one block doesn't leave a gap at the start of the next.
  const segs = ds.segments.filter((sg, i) => sg && sg.name === name && segBorough(i, sg) === borough).map((sg) => sg.nodes.map((n) => ds.nodes[n]))
  const mids = segs.map((pts) => pts[Math.floor(pts.length / 2)])
  const mx = mids.reduce((a, q) => a + q[0], 0) / mids.length, my = mids.reduce((a, q) => a + q[1], 0) / mids.length
  let sxx = 0, syy = 0, sxy = 0
  for (const [x, y] of mids) { const dx = (x - mx) * KX, dy = (y - my) * KY; sxx += dx * dx; syy += dy * dy; sxy += dx * dy }
  const th = Math.atan2(2 * sxy, sxx - syy) / 2
  const order = (q) => (q[0] - mx) * KX * Math.cos(th) + (q[1] - my) * KY * Math.sin(th)
  segs.sort((a, b) => order(a[Math.floor(a.length / 2)]) - order(b[Math.floor(b.length / 2)]))
  for (let pts of segs) {
    if (order(pts[0]) > order(pts.at(-1))) pts = pts.slice().reverse()
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], steps = Math.max(1, Math.round(dist(a, b) / 5))
      for (let t = 0; t <= steps; t++) {
        const p = [a[0] + ((b[0] - a[0]) * t) / steps, a[1] + ((b[1] - a[1]) * t) / steps]
        if (near(p)) continue
        kept++
        const key = cellOf(p).join(',')
        cell.set(key, [...(cell.get(key) ?? []), p])
      }
    }
  }
  return (kept * (SPACE + 2.5)) / MI
}
const BID = Object.fromEntries(Object.entries(NAME).map(([k, v]) => [v, k]))
log('\ntop corridors (street within a borough): sites, miles of street, sites per mile')
for (const [k, n] of corridors.slice(0, 8)) {
  const [b, name] = k.split('|'), mi = streetMiles(BID[b], name)
  log(`  ${n} ${k}, ${mi.toFixed(1)} mi, ${(n / mi).toFixed(1)} per mi`)
}
log(`  ${corridors.length} streets with at least one site, counting each borough's part separately; ${corridors.filter((c) => c[1] === 1).length} have exactly one`)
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

// Spread: sites with no other site within half a mile.
const lonely = sites.filter((s) => !sites.some((t) => t !== s && dist(s.p, t.p) <= MI / 2))
log(`\nsites with no other site within half a mile: ${lonely.length} of ${sites.length}`)
for (const s of lonely) log(`    ${s.name}, ${s.borough}`)

// Clusters: circles with a half-mile radius (0.79 sq mi) centred on a site, ranked by sites inside, no two overlapping.
const R = MI / 2
const scored = sites.map((s) => ({ s, inside: sites.filter((t) => dist(s.p, t.p) <= R) })).sort((a, b) => b.inside.length - a.inside.length)
const hot = []
for (const x of scored) if (hot.every((h) => dist(h.s.p, x.s.p) > 2 * R)) hot.push(x)
const topNames = (h) => {
  const names = {}
  for (const t of h.inside) names[t.name] = (names[t.name] ?? 0) + 1
  return Object.entries(names).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
log('\nclusters (sites within half a mile):')
hot.slice(0, 12).forEach((h, i) => {
  const top = topNames(h).slice(0, 5).map(([n, c]) => `${n} ${c}`).join(', ')
  log(`  ${i + 1}. ${h.inside.length} in ${h.s.borough} at ${h.s.p[1].toFixed(4)},${h.s.p[0].toFixed(4)} (on ${h.s.name}): ${top}`)
})
const big = hot.filter((h) => h.inside.length >= 18)
const bigBy = {}
for (const h of big) bigBy[h.s.borough] = (bigBy[h.s.borough] ?? 0) + 1
log(`  clusters with 18 or more: ${big.length} (${Object.entries(bigBy).map(([b, n]) => `${b} ${n}`).join(', ')}); of the top five, ${hot.slice(0, 5).filter((h) => h.s.borough === 'brooklyn').length} in Brooklyn`)
const manTop = hot.find((h) => h.s.borough === 'manhattan')
log(`  Manhattan's densest: ${manTop.inside.length} at ${manTop.s.p[1].toFixed(4)},${manTop.s.p[0].toFixed(4)} on ${manTop.s.name}`)
for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) log(`  clusters ${i + 1} and ${j + 1}: ${(dist(hot[i].s.p, hot[j].s.p) / MI).toFixed(1)} mi apart`)
const circle = cityAvg * Math.PI * (R / MI) ** 2
log(`  citywide average: ${cityAvg.toFixed(1)} per sq mi, ${circle.toFixed(1)} per half-mile circle; cluster 1 is ${(hot[0].inside.length / circle).toFixed(1)} times that`)

// Manhattan's south, measured on the street grid (tilted about 29 degrees east of north), not by latitude: a site's
// place along the avenues, against the line of 59th Street and of 14th Street, fitted through their nodes.
const man = sites.filter((s) => s.borough === 'manhattan')
const TILT = (29 * Math.PI) / 180
const along = (p) => (p[0] * KX) * Math.sin(TILT) + (p[1] * KY) * Math.cos(TILT)
const streetLine = (names) => {
  const v = []
  for (const sg of ds.segments) if (sg && names.includes(sg.name)) for (const n of sg.nodes) { const p = ds.nodes[n]; if (p[1] > 40.70 && p[1] < 40.80 && p[0] < -73.94) v.push(along(p)) }
  return v.reduce((a, b) => a + b, 0) / v.length
}
const L59 = streetLine(['West 59th Street', 'East 59th Street', 'Central Park South']), L14 = streetLine(['West 14th Street', 'East 14th Street'])
const ON = 25 // metres either side of the line count as on the street
const south = (L) => man.filter((s) => along(s.p) < L - ON), on = (L) => man.filter((s) => Math.abs(along(s.p) - L) <= ON)
log(`\nManhattan: ${man.length}; south of 59th Street: ${south(L59).length} (on it: ${on(L59).map((s) => s.name).join(', ')}); south of 14th Street: ${south(L14).length} (on it: ${on(L14).map((s) => s.name).join(', ')})`)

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

const streets = [...new Set(sites.map((s) => s.name))].sort()
const BORO = ['brooklyn', 'queens', 'manhattan', 'bronx', 'staten-island']
const HEAD = ['northbound', 'eastbound', 'southbound', 'westbound']
// Street labels inside a ring: the top streets, each at a point on its street between 0.4 and 0.8 of the radius out
// from the center, as far as possible from the labels already placed, and turned along the street there (the main
// axis of its nodes nearby), in degrees clockwise on screen, kept between -90 and 90.
const streetLabels = (h, names) => {
  const placed = []
  return names.map((name) => {
    const pts = []
    for (const sg of ds.segments) if (sg?.name === name) for (const n of sg.nodes) { const q = ds.nodes[n]; if (dist(q, h.s.p) < R) pts.push(q) }
    const ring = pts.filter((q) => dist(q, h.s.p) >= 0.4 * R && dist(q, h.s.p) <= 0.8 * R)
    const cands = ring.length ? ring : pts
    const score = (q) => (placed.length ? Math.min(...placed.map((o) => dist(o, q))) : 0)
    const at = cands.reduce((a, q) => (score(q) > score(a) ? q : a), cands[0])
    if (placed.length && score(at) < 280) return null // too close to a label already placed: left out
    placed.push(at)
    const near = pts.filter((q) => dist(q, at) < 300).map((q) => [X(q[0]), Y(q[1])])
    const mx = near.reduce((a, q) => a + q[0], 0) / near.length, my = near.reduce((a, q) => a + q[1], 0) / near.length
    let sxx = 0, syy = 0, sxy = 0
    for (const [x, y] of near) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my) }
    let deg = (Math.atan2(2 * sxy, sxx - syy) / 2) * 180 / Math.PI
    if (deg > 90) deg -= 180
    if (deg < -90) deg += 180
    return [streets.indexOf(name), h.inside.filter((t) => t.name === name).length, r1(X(at[0])), r1(Y(at[1])), Math.round(deg)]
  }).filter(Boolean)
}
const out = {
  w: Math.ceil(maxX + 4),
  h: Math.ceil(maxY + 4),
  land,
  streets,
  heads: HEAD,
  sites: sites.map((s) => [r1(X(s.p[0])), r1(Y(s.p[1])), streets.indexOf(s.name), HEAD.indexOf(s.heading), BORO.indexOf(s.borough)]),
  // [x, y, r, sites inside, [[street, sites inside, label x, label y, angle], ...top 4]]
  hot: hot.slice(0, 5).map((h) => [r1(X(h.s.p[0])), r1(Y(h.s.p[1])), r1(R / UNIT), h.inside.length, streetLabels(h, topNames(h).slice(0, 4).map(([n]) => n))]),
}
mkdirSync(OUT, { recursive: true })
writeFileSync(new URL('cameras.json', OUT), JSON.stringify(out))
log(`\nwrote site/curb/speed-cameras/cameras.json: ${out.w}x${out.h}, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`)
