// Where do street-cleaning tickets and DSNY broom visits say a block is swept, and do they agree with DOT's broom
// signs? Puts all three on the same block sides of the city centerline (CSCL), then reports, per borough and per
// neighborhood: how often tickets land where DOT has a broom sign, whether the ticket's days and hours match the
// sign, and how many block sides with no broom sign on file have tickets or broom visits anyway (the gaps Dodger
// marks "no data"). Read-only; needs the five downloads below in <dir> (about 330 MB; delete them afterwards).
//
//   node scripts/review/sweep-evidence.ts <dir> [--json out.json] [--min 3] [--dodger <dataset.json>]
//
// --dodger also checks a Dodger build (public/data/parkslope.json or a whole-borough build): each block face is
// matched to a centerline side, then its "no data" faces and the rules it shows are compared with the tickets.
//
// Downloads (NYC Open Data, no key):
//   B=https://data.cityofnewyork.us/resource
//   curl -o centerline.json "$B/inkn-q76z.json?\$select=physicalid,b5sc,boroughcode,full_street_name,l_low_hn,l_high_hn,r_low_hn,r_high_hn,number_park_lanes,rw_type,status,the_geom&\$limit=200000"
//   curl -o signs.csv "$B/nfid-uabd.csv?\$select=borough,on_street,from_street,to_street,side_of_street,sign_description,sign_x_coord,sign_y_coord&\$where=record_type='Current'&\$limit=1000000"
//   curl -o tickets21.csv "$B/9mwx-gamw.csv?\$select=violation_county,street_code1,street_code2,street_code3,house_number,street_name,violation_in_front_of_or,issue_date,violation_time,days_parking_in_effect,from_hours_in_effect,to_hours_in_effect,violation_precinct&\$where=violation_code=21&\$limit=3000000"
//      (9mwx-gamw is Parking Violations Issued FY2026, Jul 2025 to Jun 2026; violation code 21 is street cleaning.
//       Save more years as tickets21_fy25.csv and so on: FY2025 is m5vz-tzqv, FY2027 so far pvqr-7yc4.)
//   curl -o sweep_by_segment.json "$B/c23c-uwsm.json?\$select=physical_id,count(*) as n&\$where=date_visited>='2025-07-01'&\$group=physical_id&\$limit=200000"
//      (SweepNYC: DSNY mechanical broom GPS visits per centerline segment)
//   curl -L -o nta.geojson "$B/9nt8-h7nd.geojson?\$limit=500"
//
// How tickets are placed: a ticket's street_code1 is the street's DCP code, so borough digit + street_code1 is the
// centerline's b5sc; the house number picks the segment and its parity picks the side; "O" (opposite) flips it.
// Signs are snapped to the nearest centerline segment with the same street name within 40 m, and side_of_street
// (N/S/E/W) is turned into left or right of the segment's drawing direction.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import proj4 from 'proj4'
import { EPSG_2263 } from '../build-data/config.ts'
import { parseSign } from '../../src/engine/signs.ts'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: node scripts/review/sweep-evidence.ts <dir> [--json out.json] [--min 3]')
  process.exit(1)
}
const opt = (name: string) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : null)
const jsonOut = opt('json')
const MIN = Number(opt('min') ?? 3)
// Every tickets21*.csv in <dir> is read, so more fiscal years (same query on another year's dataset) add up.
const ticketFiles = readdirSync(dir).filter((f) => /^tickets21.*\.csv$/.test(f)).map((f) => join(dir, f))

const BORO = ['', 'Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island']
const KX = 111320 * Math.cos((40.7 * Math.PI) / 180), KY = 110540
const toWgs = proj4(EPSG_2263, 'EPSG:4326')

// ---------- CSV ----------
function* csv(file: string) {
  const text = readFileSync(file, 'utf8')
  let i = text.indexOf('\n') + 1
  const header = parseLine(text.slice(0, i - 1))
  while (i < text.length) {
    let j = i, q = false
    while (j < text.length && (q || text[j] !== '\n')) { if (text[j] === '"') q = !q; j++ }
    const vals = parseLine(text.slice(i, j))
    const row: Record<string, string> = {}
    header.forEach((h, k) => (row[h] = vals[k] ?? ''))
    yield row
    i = j + 1
  }
}
function parseLine(s: string) {
  const out: string[] = []
  let cur = '', q = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c }
    else if (c === '"') q = true
    else if (c === ',') { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out
}

// ---------- names ----------
const SUFFIX: Record<string, string> = {
  STREET: 'ST', AVENUE: 'AVE', AV: 'AVE', ROAD: 'RD', PLACE: 'PL', BOULEVARD: 'BLVD', DRIVE: 'DR', LANE: 'LN',
  COURT: 'CT', TERRACE: 'TER', PARKWAY: 'PKWY', EXPRESSWAY: 'EXPY', HIGHWAY: 'HWY', TURNPIKE: 'TPKE', SQUARE: 'SQ',
  EAST: 'E', WEST: 'W', NORTH: 'N', SOUTH: 'S', SAINT: 'ST', CRESCENT: 'CRES', LOOP: 'LOOP', WALK: 'WALK',
}
const norm = (s: string) =>
  s.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => SUFFIX[w] ?? w.replace(/^(\d+)(ST|ND|RD|TH)$/, '$1')).join(' ')

// ---------- centerline ----------
type Seg = {
  pid: string; boro: number; coords: [number, number][]; park: number; street: string
  mid: [number, number]; nta?: string
}
type Range = { pid: string; lLo: number; lHi: number; rLo: number; rHi: number }
const segs = new Map<string, Seg>()
const byB5 = new Map<string, Range[]>()
const hn = (s: string | undefined) => {
  if (!s) return NaN
  const m = s.trim().match(/^(\d+)(?:-(\d+))?/)
  if (!m) return NaN
  return m[2] !== undefined ? Number(m[1]) * 100000 + Number(m[2]) : Number(m[1])
}
type CRow = Record<string, string> & { the_geom?: { coordinates: [number, number][][] } }
for (const r of JSON.parse(readFileSync(join(dir, 'centerline.json'), 'utf8')) as CRow[]) {
  if (!r.the_geom || r.rw_type !== '1') continue
  const coords = r.the_geom.coordinates.flat() as [number, number][]
  const pid = r.physicalid
  if (!segs.has(pid)) {
    const a = coords[0], b = coords.at(-1)!
    segs.set(pid, {
      pid, boro: Number(r.boroughcode), coords, park: Number(r.number_park_lanes ?? 0),
      street: norm(r.full_street_name ?? ''), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    })
  } else segs.get(pid)!.park = Math.max(segs.get(pid)!.park, Number(r.number_park_lanes ?? 0))
  const rg = { pid, lLo: hn(r.l_low_hn), lHi: hn(r.l_high_hn), rLo: hn(r.r_low_hn), rHi: hn(r.r_high_hn) }
  if (r.b5sc && (!isNaN(rg.lLo) || !isNaN(rg.rLo))) {
    if (!byB5.has(r.b5sc)) byB5.set(r.b5sc, [])
    byB5.get(r.b5sc)!.push(rg)
  }
}

// grid index of segments, 100 m cells
const CELL = 100
const cellKey = (x: number, y: number) => `${Math.floor((x * KX) / CELL)},${Math.floor((y * KY) / CELL)}`
const grid = new Map<string, Seg[]>()
for (const s of segs.values()) {
  const keys = new Set(s.coords.map(([x, y]) => cellKey(x, y)))
  for (let i = 1; i < s.coords.length; i++) {
    const [x0, y0] = s.coords[i - 1], [x1, y1] = s.coords[i]
    const n = Math.ceil(Math.hypot((x1 - x0) * KX, (y1 - y0) * KY) / 50)
    for (let k = 1; k < n; k++) keys.add(cellKey(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n))
  }
  for (const k of keys) { if (!grid.has(k)) grid.set(k, []); grid.get(k)!.push(s) }
}
/** Distance in meters from p to segment s, and the direction (meters) of the piece nearest to p. */
function near(p: [number, number], s: Seg) {
  let best = Infinity, dir: [number, number] = [0, 0]
  for (let i = 1; i < s.coords.length; i++) {
    const ax = s.coords[i - 1][0] * KX, ay = s.coords[i - 1][1] * KY
    const bx = s.coords[i][0] * KX, by = s.coords[i][1] * KY
    const px = p[0] * KX, py = p[1] * KY
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy
    const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0
    const d = Math.hypot(px - ax - t * dx, py - ay - t * dy)
    if (d < best) { best = d; dir = [dx, dy] }
  }
  return { d: best, dir }
}

// ---------- neighborhoods ----------
const pip = (p: [number, number], ring: number[][]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
type NtaF = { properties: Record<string, string>; geometry: { type: string; coordinates: number[][][] | number[][][][] } }
const ntas = (JSON.parse(readFileSync(join(dir, 'nta.geojson'), 'utf8')).features as NtaF[]).map((f) => {
  const rings = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : (f.geometry.coordinates as number[][][][]).map((p) => p[0])) as number[][][]
  const xs = rings.flat().map((c) => c[0]), ys = rings.flat().map((c) => c[1])
  return { name: f.properties.ntaname, boro: f.properties.boroname, rings, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
})
for (const s of segs.values()) {
  const [x, y] = s.mid
  s.nta = ntas.find((a) => x >= a.bb[0] && x <= a.bb[2] && y >= a.bb[1] && y <= a.bb[3] && a.rings.some((r) => pip(s.mid, r)))?.name
}

// ---------- signs ----------
type Side = {
  anySign: number; broom: number; broomDays: Set<number>; broomWin: Map<string, number>
  tix: number; dow: number[]; tixWin: Map<string, number>
}
const sides = new Map<string, Side>()
const side = (k: string) => {
  let s = sides.get(k)
  if (!s) sides.set(k, (s = { anySign: 0, broom: 0, broomDays: new Set(), broomWin: new Map(), tix: 0, dow: [0, 0, 0, 0, 0, 0, 0], tixWin: new Map() }))
  return s
}
const COMPASS: Record<string, [number, number]> = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] }
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const signStats = { total: 0, snapped: 0, noCoord: 0, noMatch: 0, broom: 0, broomSnapped: 0 }
const parseCache = new Map<string, ReturnType<typeof parseSign>>()
for (const r of csv(join(dir, 'signs.csv'))) {
  signStats.total++
  const x = Number(r.sign_x_coord), y = Number(r.sign_y_coord)
  let p = parseCache.get(r.sign_description)
  if (!p) parseCache.set(r.sign_description, (p = parseSign(r.sign_description)))
  const cleaning = p.status === 'rules' ? p.rules.filter((q) => q.kind === 'cleaning') : []
  if (cleaning.length) signStats.broom++
  if (!x || !y) { signStats.noCoord++; continue }
  const ll = toWgs.forward([x, y]) as [number, number]
  const want = norm(r.on_street)
  let best: Seg | null = null, bd = 40, bdir: [number, number] = [0, 0]
  const cx = Math.floor((ll[0] * KX) / CELL), cy = Math.floor((ll[1] * KY) / CELL)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const s of grid.get(`${cx + i},${cy + j}`) ?? []) {
      if (s.street !== want) continue
      const { d, dir } = near(ll, s)
      if (d < bd) { bd = d; best = s; bdir = dir }
    }
  }
  const comp = COMPASS[r.side_of_street]
  if (!best || !comp) { signStats.noMatch++; continue }
  signStats.snapped++
  const left = -bdir[1] * comp[0] + bdir[0] * comp[1] > 0
  const sd = side(best.pid + (left ? 'L' : 'R'))
  if (p.status !== 'ignored') sd.anySign++
  if (cleaning.length) {
    signStats.broomSnapped++
    sd.broom++
    for (const c of cleaning) {
      c.days.forEach((d) => sd.broomDays.add(d))
      const w = `${hhmm(c.start)}-${hhmm(c.end)}`
      sd.broomWin.set(w, (sd.broomWin.get(w) ?? 0) + 1)
    }
  }
}

// ---------- tickets ----------
const COUNTY: Record<string, number> = { NY: 1, MN: 1, BX: 2, BRONX: 2, K: 3, KINGS: 3, BK: 3, Q: 4, QNS: 4, QN: 4, R: 5, RICH: 5, ST: 5 }
const tStats = { total: 0, placed: 0, noHouse: 0, noStreet: 0, noRange: 0, frontUnknown: 0 }
/** "0830A" -> 08:30 */
const tktTime = (s: string) => {
  const m = s.match(/^(\d\d)(\d\d)([AP])$/)
  if (!m) return null
  let h = Number(m[1]) % 12
  if (m[3] === 'P') h += 12
  return `${String(h).padStart(2, '0')}:${m[2]}`
}
for (const r of ticketFiles.flatMap((f) => [...csv(f)])) {
  tStats.total++
  const boro = COUNTY[r.violation_county.toUpperCase()]
  const n = hn(r.house_number)
  if (!boro || !r.street_code1 || r.street_code1 === '0') { tStats.noStreet++; continue }
  if (isNaN(n)) { tStats.noHouse++; continue }
  const ranges = byB5.get(`${boro}${r.street_code1.padStart(5, '0')}`)
  const par = n % 2
  let hit: string | null = null
  for (const g of ranges ?? []) {
    if (!isNaN(g.lLo) && n >= Math.min(g.lLo, g.lHi) && n <= Math.max(g.lLo, g.lHi) && g.lLo % 2 === par) { hit = g.pid + 'L'; break }
    if (!isNaN(g.rLo) && n >= Math.min(g.rLo, g.rHi) && n <= Math.max(g.rLo, g.rHi) && g.rLo % 2 === par) { hit = g.pid + 'R'; break }
  }
  if (!hit || !segs.has(hit.slice(0, -1))) { tStats.noRange++; continue }
  const fo = r.violation_in_front_of_or
  if (fo === 'O') hit = hit.slice(0, -1) + (hit.endsWith('L') ? 'R' : 'L')
  else if (fo !== 'F') tStats.frontUnknown++
  tStats.placed++
  const sd = side(hit)
  sd.tix++
  const dt = new Date(r.issue_date.slice(0, 10) + 'T12:00:00Z')
  if (!isNaN(dt.getTime())) sd.dow[dt.getUTCDay()]++
  const a = tktTime(r.from_hours_in_effect), b = tktTime(r.to_hours_in_effect)
  if (a && b) sd.tixWin.set(`${a}-${b}`, (sd.tixWin.get(`${a}-${b}`) ?? 0) + 1)
}

// ---------- broom visits ----------
const visits = new Map<string, number>()
for (const r of JSON.parse(readFileSync(join(dir, 'sweep_by_segment.json'), 'utf8')) as { physical_id: string; n: string }[]) visits.set(r.physical_id, Number(r.n))

// ---------- compare ----------
const mode = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0]
/** Sweep days the tickets point to: days holding at least 20% of the side's tickets. */
const tixDays = (s: Side) => new Set(s.dow.flatMap((c, d) => (c >= Math.max(2, s.tix * 0.2) ? [d] : [])))
const sameSet = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((x) => b.has(x))
const subset = (a: Set<number>, b: Set<number>) => [...a].every((x) => b.has(x))
/** Tickets often get AM and PM wrong ("1230A" for 12:30 PM), so windows are compared on a 12-hour clock. */
const half = (w: string) => w.split('-').map((t) => { const [h, m] = t.split(':').map(Number); return ((h % 12) * 60 + m) }).join('-')
const winIn = (tw: string, ws: Iterable<string>) => [...ws].some((w) => half(w) === half(tw))

type Row = {
  sides: number; broom: number; anySignNoBroom: number; noSign: number
  broomTix1: number; broomTixMin: number; tixMin: number; tixMinBroom: number
  bothCompared: number; daysSame: number; daysSubset: number; winCompared: number; winSame: number
  gap: number; gapTix1: number; gapTixMin: number; gapVisit: number; gapEither: number; gapRuleReady: number
  gapNothing: number; broomVisit: number; broomNothing: number
}
const empty = (): Row => ({
  sides: 0, broom: 0, anySignNoBroom: 0, noSign: 0, broomTix1: 0, broomTixMin: 0, tixMin: 0, tixMinBroom: 0,
  bothCompared: 0, daysSame: 0, daysSubset: 0, winCompared: 0, winSame: 0,
  gap: 0, gapTix1: 0, gapTixMin: 0, gapVisit: 0, gapEither: 0, gapRuleReady: 0, gapNothing: 0, broomVisit: 0, broomNothing: 0,
})
const byBoro = new Map<string, Row>(), byNta = new Map<string, Row>()
const get = (m: Map<string, Row>, k: string) => m.get(k) ?? (m.set(k, empty()), m.get(k)!)
const blank = side('__none')
sides.delete('__none')
const examples: Record<string, unknown>[] = []
// Side check: on segments with a broom sign on one side only, where do that segment's tickets land? If sides were
// assigned at random it would be about half.
const sideCheck = { segments: 0, onSigned: 0, onOther: 0 }
for (const s of segs.values()) {
  if (s.park < 1) continue // CSCL says the segment has no parking lane
  const v = visits.get(s.pid) ?? 0
  const L = sides.get(s.pid + 'L'), R = sides.get(s.pid + 'R')
  if (!!L?.broom !== !!R?.broom && (L?.tix ?? 0) + (R?.tix ?? 0) >= MIN) {
    sideCheck.segments++
    sideCheck.onSigned += (L?.broom ? L.tix : R!.tix)
    sideCheck.onOther += (L?.broom ? (R?.tix ?? 0) : (L?.tix ?? 0))
  }
  for (const lr of ['L', 'R']) {
    const sd = sides.get(s.pid + lr) ?? blank
    const rows = [get(byBoro, BORO[s.boro]), get(byNta, `${BORO[s.boro]}|${s.nta ?? '(none)'}`)]
    const hasBroom = sd.broom > 0
    const td = tixDays(sd)
    for (const r of rows) {
      r.sides++
      if (hasBroom) {
        r.broom++
        if (v) r.broomVisit++
        if (!sd.tix && !v) r.broomNothing++
        if (sd.tix) r.broomTix1++
        if (sd.tix >= MIN) r.broomTixMin++
      } else {
        r.gap++
        if (sd.anySign) r.anySignNoBroom++
        else r.noSign++
        if (sd.tix) r.gapTix1++
        if (sd.tix >= MIN) r.gapTixMin++
        if (v) r.gapVisit++
        if (sd.tix >= MIN || v) r.gapEither++
        if (sd.tix >= MIN && td.size && mode(sd.tixWin)) r.gapRuleReady++
        if (!sd.tix && !v) r.gapNothing++
      }
      if (sd.tix >= MIN) {
        r.tixMin++
        if (hasBroom) r.tixMinBroom++
      }
      if (hasBroom && sd.tix >= MIN && td.size) {
        r.bothCompared++
        if (sameSet(td, sd.broomDays)) r.daysSame++
        if (subset(td, sd.broomDays)) r.daysSubset++
        const tw = mode(sd.tixWin)
        if (tw) {
          r.winCompared++
          if (winIn(tw, sd.broomWin.keys())) r.winSame++
        }
      }
    }
    if (!hasBroom && sd.tix >= MIN && examples.length < 4000)
      examples.push({ boro: BORO[s.boro], nta: s.nta, street: s.street, side: lr, pid: s.pid, tickets: sd.tix, days: [...td], window: mode(sd.tixWin), visits: v, mid: s.mid })
  }
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '-')
console.log(`signs: ${JSON.stringify(signStats)}`)
console.log(`tickets (${ticketFiles.map((f) => f.split('/').at(-1)).join(', ')}): ${JSON.stringify(tStats)}`)
console.log(`side check: ${sideCheck.segments} segments signed on one side only; ${pct(sideCheck.onSigned, sideCheck.onSigned + sideCheck.onOther)} of their tickets land on the signed side`)
console.log(`centerline: ${segs.size} street segments; broom visits on ${visits.size} segments`)
console.log(`\nBlock sides with a parking lane (CSCL). "Gap" = no DOT broom sign on that side. Tickets = code 21 (street cleaning) in the files read; strong = ${MIN}+ tickets. Nothing = no ticket and no broom visit.`)
const head = 'area | sides | broom sign | gap (no sign at all / signs, no broom) | signed sides with 1+ / strong tickets | strong-ticket sides that have a broom sign | days match (exact / within sign) | hours match | signed sides with broom visits (neither tickets nor visits) | gap sides: 1+ tickets / strong / broom visit / either / nothing / rule from tickets'
const line = (k: string, r: Row) =>
  `${k} | ${r.sides} | ${pct(r.broom, r.sides)} | ${pct(r.gap, r.sides)} (${pct(r.noSign, r.sides)} / ${pct(r.anySignNoBroom, r.sides)}) | ${pct(r.broomTix1, r.broom)} / ${pct(r.broomTixMin, r.broom)} | ${pct(r.tixMinBroom, r.tixMin)} | ${pct(r.daysSame, r.bothCompared)} / ${pct(r.daysSubset, r.bothCompared)} | ${pct(r.winSame, r.winCompared)} | ${pct(r.broomVisit, r.broom)} (neither ${pct(r.broomNothing, r.broom)}) | ${pct(r.gapTix1, r.gap)} / ${pct(r.gapTixMin, r.gap)} / ${pct(r.gapVisit, r.gap)} / ${pct(r.gapEither, r.gap)} / ${pct(r.gapNothing, r.gap)} / ${r.gapRuleReady}`
console.log(head)
for (const b of BORO.slice(1)) if (byBoro.has(b)) console.log(line(b, byBoro.get(b)!))
console.log('\nNeighborhoods where 40%+ of sides have no broom sign (at least 200 sides):')
console.log(head)
const weak = [...byNta].filter(([, r]) => r.sides >= 200 && r.gap / r.sides >= 0.4).sort((a, b) => b[1].gap / b[1].sides - a[1].gap / a[1].sides)
for (const [k, r] of weak) console.log(line(k.replace('|', ' / '), r))
// ---------- a Dodger build ----------
const dodgerFile = opt('dodger')
let dodger: Record<string, unknown> | null = null
if (dodgerFile) {
  type DFace = { segment: number; side: 'L' | 'R'; name: string; rules: { kind: string; days: number[]; start: number; end: number }[]; disqualified: string | null }
  const ds = JSON.parse(readFileSync(dodgerFile, 'utf8')) as { nodes: [number, number][]; segments: { nodes: number[]; name: string }[]; blockFaces: DFace[] }
  const d = { faces: 0, matched: 0, noData: 0, noDataTixMin: 0, noDataVisit: 0, noDataNothing: 0, noDataRuleReady: 0,
    swept: 0, sweptTix1: 0, compared: 0, daysWithin: 0, daysSame: 0, winCompared: 0, winSame: 0, viableNoBroomTixMin: 0 }
  const winMiss = new Map<string, number>()
  for (const f of ds.blockFaces) {
    if (f.disqualified === 'notParking') continue
    d.faces++
    const sg = ds.segments[f.segment]
    const a = ds.nodes[sg.nodes[0]], b = ds.nodes[sg.nodes.at(-1)!]
    const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const fdir = [(b[0] - a[0]) * KX, (b[1] - a[1]) * KY]
    const want = norm(sg.name ?? '')
    let best: Seg | null = null, bd = 30, bdir: [number, number] = [0, 0]
    const cx = Math.floor((m[0] * KX) / CELL), cy = Math.floor((m[1] * KY) / CELL)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(`${cx + i},${cy + j}`) ?? []) {
      if (s.street !== want) continue
      const n = near(m, s)
      if (n.d < bd) { bd = n.d; best = s; bdir = n.dir }
    }
    if (!best) continue
    d.matched++
    const same = fdir[0] * bdir[0] + fdir[1] * bdir[1] >= 0
    const sd = sides.get(best.pid + (same === (f.side === 'L') ? 'L' : 'R')) ?? blank
    const v = visits.get(best.pid) ?? 0
    const td = tixDays(sd)
    const clean = f.rules.filter((r) => r.kind === 'cleaning')
    if (f.disqualified === 'noData') {
      d.noData++
      if (sd.tix >= MIN) d.noDataTixMin++
      if (v) d.noDataVisit++
      if (!sd.tix && !v) d.noDataNothing++
      if (sd.tix >= MIN && td.size && mode(sd.tixWin)) d.noDataRuleReady++
    } else if (!clean.length && sd.tix >= MIN) d.viableNoBroomTixMin++
    if (clean.length) {
      d.swept++
      if (sd.tix) d.sweptTix1++
      if (sd.tix >= MIN && td.size) {
        const days = new Set(clean.flatMap((r) => r.days))
        d.compared++
        if (subset(td, days)) d.daysWithin++
        if (sameSet(td, days)) d.daysSame++
        const tw = mode(sd.tixWin)
        if (tw) {
          d.winCompared++
          const ws = clean.map((r) => `${hhmm(r.start)}-${hhmm(r.end)}`)
          if (winIn(tw, ws)) d.winSame++
          else { const k = `tickets ${tw} / app ${ws.join(' ')}`; winMiss.set(k, (winMiss.get(k) ?? 0) + 1) }
        }
      }
    }
  }
  dodger = { ...d, topHourMismatches: [...winMiss].sort((x, y) => y[1] - x[1]).slice(0, 15) }
  console.log(`\nDodger build ${dodgerFile.split('/').slice(-2).join('/')}: ${d.faces} faces (not-parking left out), ${pct(d.matched, d.faces)} matched to a centerline side`)
  console.log(`  "no data" faces: ${d.noData}; ${MIN}+ tickets ${pct(d.noDataTixMin, d.noData)}, broom visits ${pct(d.noDataVisit, d.noData)}, neither tickets nor visits ${pct(d.noDataNothing, d.noData)}; a rule could come from tickets on ${d.noDataRuleReady}`)
  console.log(`  faces with a broom rule: ${d.swept}; 1+ tickets ${pct(d.sweptTix1, d.swept)}; where ${MIN}+ tickets, ticket days within the app's days ${pct(d.daysWithin, d.compared)} (exact ${pct(d.daysSame, d.compared)}), hours match ${pct(d.winSame, d.winCompared)} of ${d.winCompared}`)
  console.log(`  parkable faces with no broom rule but ${MIN}+ tickets: ${d.viableNoBroomTixMin}`)
  console.log(`  most common hour mismatches: ${[...winMiss].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, n]) => `${k} (${n})`).join('; ')}`)
}

if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ min: MIN, signStats, tStats, sideCheck, dodger, boroughs: Object.fromEntries(byBoro), neighborhoods: Object.fromEntries(byNta), gapExamples: examples }, null, 1))
