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
import { cornerIndex, findCamera, parseLocation, readCorrections } from '../build-data/cameras.ts'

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

// Tickets per site: the build's cached ticket counts (data/raw/cameras/tickets-<dataset>.json, written by
// `npm run build-cameras`), each location matched to its block again the way the build does, and summed per site.
// Several spellings of one location ("N CONDUIT AVE", "N.CONDUIT AVE") land on the same site.
const tixFile = new URL(`../../data/raw/cameras/tickets-${cov.camerasFrom?.tickets}.json`, import.meta.url)
const siteKey = (seg, dir) => `${seg}|${dir}`
// `speed` is in the tiles' order, so the tiles' own dir indexes it.
const siteByKey = new Map()
all.filter((s) => s.kind === 'speed').forEach((s, i) => { if (speed[i].borough) siteByKey.set(siteKey(s.seg, s.dir), speed[i]) })
// Neighborhood names from NYC DCP's 2020 Neighborhood Tabulation Areas (NYC Open Data 9nt8-h7nd), if downloaded to
// data/raw/cameras/nta2020-9nt8-h7nd.json (https://data.cityofnewyork.us/resource/9nt8-h7nd.geojson?$limit=500).
let ntas = []
try { ntas = JSON.parse(readFileSync(new URL('../../data/raw/cameras/nta2020-9nt8-h7nd.json', import.meta.url), 'utf8')).features } catch { /* names left out */ }
const ntaAt = (p) => ntas.find((f) => f.geometry.coordinates.some((poly) => inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h))))?.properties.ntaname ?? '?'
let tix = null
try { tix = JSON.parse(readFileSync(tixFile, 'utf8')).rows.filter((r) => r.kind === 'speed' && r.tickets >= 10) } catch { log(`\nno cached tickets at ${tixFile.pathname}: run npm run build-cameras first; tickets per site skipped`) }
if (tix) {
  const crossings = cornerIndex(ds)
  const fixes = readCorrections().locations
  let matchedTix = 0, unmatchedTix = 0, offMap = 0
  for (const row of tix) {
    const fix = fixes[`${row.borough}|${row.text}`]
    if (fix === null) { unmatchedTix += row.tickets; continue }
    const m = row.borough ? findCamera(ds, crossings, row.borough, parseLocation(fix ?? row.text)) : null
    const s = m && siteByKey.get(siteKey(m.seg, m.dir))
    if (!m) { unmatchedTix += row.tickets; continue }
    if (!s) { offMap += row.tickets; continue }
    s.tickets = (s.tickets ?? 0) + row.tickets
    ;(s.texts ??= []).push(`${row.text} (${row.tickets})`)
    matchedTix += row.tickets
  }
  const allTix = tix.reduce((a, r) => a + r.tickets, 0)
  const withTix = sites.filter((s) => s.tickets)
  log(`\ntickets per site (code 36, locations with 10+ tickets): ${allTix} tickets at ${tix.length} locations; ${matchedTix} matched to the ${withTix.length} mapped sites, ${unmatchedTix} at locations that didn't match a block, ${offMap} outside the five boroughs`)
  let allCode36 = 0
  // Every code 36 ticket in the window, small locations included, straight from NYC Open Data (skipped offline).
  try {
    const q = new URLSearchParams({ $select: 'count(*) as n,min(issue_date) as a,max(issue_date) as b', $where: "violation_code='36' and issuing_agency='V'" })
    const [r] = await (await fetch(`https://data.cityofnewyork.us/resource/${cov.camerasFrom?.tickets}.json?${q}`, { headers: { 'User-Agent': 'dodger-build-data' } })).json()
    allCode36 = Number(r.n)
    log(`  all code 36 tickets in the dataset now: ${r.n}, issued ${r.a.slice(0, 10)} to ${r.b.slice(0, 10)}, ${(r.n / 172).toFixed(0)} a day`)
  } catch (e) { log(`  all code 36 tickets: not fetched (${e})`) }
  const byT = withTix.slice().sort((a, b) => b.tickets - a.tickets)
  // June 7 to November 25, 2026, both days counted: the method box's window.
  const DAYS = 172
  log(`  window: ${DAYS} days (June 7 to November 25, 2026)`)
  byT.slice(0, 12).forEach((s, i) => log(`  ${i + 1}. ${s.tickets} tickets, ${(s.tickets / DAYS).toFixed(0)} a day (one every ${((DAYS * 24 * 60) / s.tickets).toFixed(1)} minutes), ${ntaAt(s.p)}: ${s.name} ${s.heading}, ${s.borough}, at ${s.p[1].toFixed(4)},${s.p[0].toFixed(4)}; ${s.texts.join('; ')}`))
  const share = (n) => byT.slice(0, n).reduce((a, s) => a + s.tickets, 0) / matchedTix
  const top1 = Math.round(withTix.length / 100)
  log(`  top 1% (${top1} sites): ${(share(top1) * 100).toFixed(1)}% of matched tickets; top 50: ${(share(50) * 100).toFixed(1)}%; top 10: ${(share(10) * 100).toFixed(1)}%; top 10%: ${(share(Math.round(withTix.length / 10)) * 100).toFixed(1)}%`)
  const sum = (n) => byT.slice(0, n).reduce((a, s) => a + s.tickets, 0)
  if (allCode36) log(`  of all ${allCode36} code 36 tickets: top ${top1} sites ${sum(top1)} (${((sum(top1) / allCode36) * 100).toFixed(1)}%), top 10% (${Math.round(withTix.length / 10)} sites) ${((sum(Math.round(withTix.length / 10)) / allCode36) * 100).toFixed(1)}%, mapped sites ${((matchedTix / allCode36) * 100).toFixed(1)}%`)
  const sorted = withTix.map((s) => s.tickets).sort((a, b) => a - b)
  log(`  median site: ${sorted[Math.floor(sorted.length / 2)]} tickets, ${(sorted[Math.floor(sorted.length / 2)] / DAYS).toFixed(1)} a day; half of all matched tickets come from the top ${(() => { let t = 0, k = 0; for (const s of byT) { t += s.tickets; k++; if (t >= matchedTix / 2) return k } })()} sites`)
  // North Conduit Avenue itself: South Conduit Avenue and North Conduit Boulevard are other streets.
  const conduit = withTix.filter((s) => s.name === 'North Conduit Avenue')
  log(`  North Conduit Avenue sites: ${conduit.length} (${[...new Set(conduit.map((s) => s.heading))].join(', ')}), ${conduit.reduce((a, s) => a + s.tickets, 0)} tickets (${((conduit.reduce((a, s) => a + s.tickets, 0) / matchedTix) * 100).toFixed(1)}%)`)
  // The busiest site's tickets by month, straight from NYC Open Data (skipped offline): the story quotes July and October.
  try {
    const [street, cross] = byT[0].texts[0].replace(/ \(\d+\)$/, '').split(/@\s*/)
    const q = new URLSearchParams({ $select: 'date_trunc_ym(issue_date) as m,count(*) as n', $where: `violation_code='36' and street_name='${street.trim()} @' and intersecting_street='${cross.trim()}'`, $group: 'm', $order: 'm' })
    const rows = await (await fetch(`https://data.cityofnewyork.us/resource/${cov.camerasFrom?.tickets}.json?${q}`, { headers: { 'User-Agent': 'dodger-build-data' } })).json()
    const days = (m) => { const d = new Date(`${m.slice(0, 7)}-01T12:00:00Z`); return new Date(d.getUTCFullYear(), d.getUTCMonth() + 1, 0).getDate() }
    log(`  busiest site by month: ${rows.map((r) => `${r.m.slice(0, 7)} ${r.n} (${(r.n / days(r.m)).toFixed(0)} a day over the whole month)`).join(', ')}`)
  } catch (e) { log(`  busiest site by month: not fetched (${e})`) }
  hot.slice(0, 5).forEach((h, i) => { const t = h.inside.reduce((a, s) => a + (s.tickets ?? 0), 0); log(`  cluster ${i + 1}: ${t} tickets at its ${h.inside.length} sites, ${((t / byT[0].tickets) * 100).toFixed(0)}% of the busiest site's`) })
  const byBoroT = {}
  for (const s of withTix) byBoroT[s.borough] = (byBoroT[s.borough] ?? 0) + s.tickets
  log(`  tickets by borough: ${Object.entries(byBoroT).sort((a, b) => b[1] - a[1]).map(([b, n]) => `${b} ${n} (${((n / matchedTix) * 100).toFixed(1)}%, ${(n / byBorough[b]).toFixed(0)} per site)`).join(', ')}`)
}

// Schools: open public and charter schools from NYC DOE's 2019-2020 School Locations (NYC Open Data wg9x-4ke6,
// the newest year with points; fetched to data/raw/cameras/schools-wg9x-4ke6.json). Private schools aren't in it.
// Counted by building (primary_building_code), since several schools often share one.
const schoolFile = new URL('../../data/raw/cameras/schools-wg9x-4ke6.json', import.meta.url)
let schools = null
try { schools = JSON.parse(readFileSync(schoolFile, 'utf8')) } catch {
  log(`\nno school file: curl 'https://data.cityofnewyork.us/resource/wg9x-4ke6.json?$select=location_code,location_name,managed_by_name,status_descriptions,primary_building_code,latitude,longitude,location_category_description&$limit=5000' > ${schoolFile.pathname}`)
}
if (schools) {
  const open = schools.filter((r) => r.status_descriptions === 'Open' && r.latitude && r.longitude).map((r) => ({ ...r, p: [Number(r.longitude), Number(r.latitude)] })).filter((r) => r.p.every(Number.isFinite) && r.p[1] > 40.4)
  const bldg = new Map()
  for (const r of open) if (!bldg.has(r.primary_building_code)) bldg.set(r.primary_building_code, r)
  const B = [...bldg.values()]
  const Q = MI / 4
  log(`\nschools: ${open.length} open public and charter schools in ${B.length} buildings (2019-2020)`)
  const perCircle = (B.length / cityMi) * Math.PI * 0.25
  log(`  citywide: ${(B.length / cityMi).toFixed(1)} school buildings per sq mi, ${perCircle.toFixed(1)} per half-mile circle; ${(open.length / cityMi * Math.PI * 0.25).toFixed(1)} schools`)
  hot.slice(0, 5).forEach((h, i) => {
    const nb = B.filter((b) => dist(b.p, h.s.p) <= R), ns = open.filter((b) => dist(b.p, h.s.p) <= R)
    log(`  cluster ${i + 1}: ${nb.length} school buildings (${(nb.length / perCircle).toFixed(1)}x the city rate), ${ns.length} schools within half a mile: ${nb.map((b) => b.location_name).join('; ')}`)
  })
  // Every site should be near a school; how near, by the nearest open school building.
  const near = sites.map((s) => Math.min(...B.map((b) => dist(b.p, s.p))))
  const within = (m) => near.filter((d) => d <= m).length
  log(`  sites with a listed school building within a quarter mile: ${within(Q)} of ${sites.length} (${((within(Q) / sites.length) * 100).toFixed(0)}%); within half a mile: ${within(R)}`)
  // Schools against sites across the city: the share of school buildings with a suspected site within a quarter mile.
  log(`  school buildings with a suspected site within a quarter mile: ${B.filter((b) => sites.some((s) => dist(b.p, s.p) <= Q)).length} of ${B.length}`)
  // Densest school areas: half-mile circles ranked by school buildings, and the sites inside.
  const sch = B.map((b) => ({ b, n: B.filter((c) => dist(b.p, c.p) <= R).length })).sort((a, c) => c.n - a.n)
  const top = []
  for (const x of sch) if (top.every((t) => dist(t.b.p, x.b.p) > 2 * R)) top.push(x)
  top.slice(0, 5).forEach((t) => log(`  school-dense circle: ${t.n} buildings around ${t.b.location_name}, ${ntaAt(t.b.p)} (${t.b.p[1].toFixed(4)},${t.b.p[0].toFixed(4)}), ${sites.filter((s) => dist(s.p, t.b.p) <= R).length} suspected sites`))
  // Borough by borough: school buildings per sq mi next to sites per sq mi.
  const bb = {}
  for (const b of B) { const k = boroughAt(b.p); bb[k] = (bb[k] ?? 0) + 1 }
  log(`  school buildings per sq mi by borough: ${Object.entries(areaMi).map(([k, a]) => `${k} ${(bb[k] ?? 0)} (${((bb[k] ?? 0) / a).toFixed(1)}), sites per building ${(byBorough[k] / (bb[k] ?? 1)).toFixed(2)}`).join('; ')}`)
}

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
