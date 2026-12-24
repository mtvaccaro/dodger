// Recovers NYC enforcement camera locations from camera tickets and matches them to Dodger's tiles. NYC publishes no
// list of speed, red light or bus lane camera locations, but DOF's parking violations file (Open Data, one dataset per
// fiscal year; FY2027 is pvqr-7yc4) carries every camera ticket with the camera's travel direction and cross street in
// street_name + intersecting_street ("SB FLATBUSH AVE @ LA" + "FAYETTE AVE"). This groups the tickets by camera,
// finds the corner in the tiles (public/data/tiles) in the ticket's borough, and picks the block the camera watches
// from the direction. Needs network, no key. Writes cameras.json and cameras.geojson to data/raw/cameras/.
//   node scripts/review/camera-locations.ts [fiscal-year dataset id]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { streetScore, streetTokens } from '../../src/engine/places.ts'
import { addTiles, emptyDataset, type Coverage, type Tile } from '../../src/engine/tiles.ts'
import type { LngLat } from '../../src/engine/geo.ts'
import type { Borough } from '../../src/engine/types.ts'

const DATASET = process.argv[2] ?? 'pvqr-7yc4'
const OUT = 'data/raw/cameras'
/** Camera violation codes (DOF ncbg-6agr): fixed cameras that name a cross street. */
const KINDS: Record<string, string> = { '36': 'speed', '7': 'redLight', '5': 'busLane' }
/** A location with fewer tickets than this in the year is a typo or a one-off, not a camera. */
const MIN_TICKETS = 10
const COUNTY: Record<string, Borough> = {
  BK: 'brooklyn', K: 'brooklyn', QN: 'queens', Q: 'queens', MN: 'manhattan', NY: 'manhattan', BX: 'bronx',
  ST: 'staten-island', R: 'staten-island',
}
const HEADING: Record<string, number> = { NB: 0, EB: 90, SB: 180, WB: 270 }

type Row = { violation_county?: string; street_name?: string; intersecting_street?: string; n: string }

async function fetchKind(code: string): Promise<Row[]> {
  const q = new URLSearchParams({
    $select: 'violation_county,street_name,intersecting_street,count(*) as n',
    $where: `violation_code='${code}' and issuing_agency='V'`,
    $group: 'violation_county,street_name,intersecting_street',
    $limit: '50000',
  })
  const res = await fetch(`https://data.cityofnewyork.us/resource/${DATASET}.json?${q}`)
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json()
}

/** street_name is cut at 20 characters and the rest runs on in intersecting_street. */
function locationText(r: Row): string {
  const a = r.street_name ?? ''
  const b = r.intersecting_street ?? ''
  return (a.length >= 20 ? a + b : `${a} ${b}`).replace(/\s+/g, ' ').trim()
}

/** "SB FLATBUSH AVE @ LAFAYETTE AVE" → { dir: 'SB', main, cross }. Also "BEACH CHANNEL DR (W/B) @ B 140TH ST". */
function parse(text: string): { dir: string | null; main: string; cross: string } | null {
  // Tickets drop spaces: "158THST", "E84TH ST", "W261ST ST", "MAINST", "B140 ST".
  let t = text
    .toUpperCase()
    .replace(/\b([NSEW])(\d)/g, '$1 $2')
    .replace(/(\d)(ST|ND|RD|TH)(ST|AVE?|PL|RD|DR|BLVD)\b/g, '$1$2 $3')
    .replace(/([A-Z]{3,})(ST|AVE)\b/g, (m, a, b) => (/(EA|WE|FIR|BOULEV|AVENU)$/.test(a) ? m : `${a} ${b}`))
  let dir: string | null = null
  const lead = /^(NB|SB|EB|WB)\b\s*/.exec(t)
  if (lead) {
    dir = lead[1]
    t = t.slice(lead[0].length)
  }
  const paren = /\(([NSEW])\/?B\)/.exec(t)
  if (paren && !dir) dir = `${paren[1]}B`
  t = t.replace(/\([^)]*\)/g, ' ')
  const parts = t.split('@').map((s) => s.trim())
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  return { dir, main: parts[0], cross: parts[1] }
}

// The city's streets, from the tiles.
const cov: Coverage = JSON.parse(readFileSync('public/data/coverage.json', 'utf8'))
const ds = emptyDataset(cov)
addTiles(
  ds,
  cov.tiles.map((t) => JSON.parse(readFileSync(`public/data/tiles/${t.file}`, 'utf8')) as Tile),
)
const boroughOf = new Map<number, Borough>()
for (const f of ds.blockFaces) if (f) boroughOf.set(f.segment, f.borough ?? 'brooklyn')

type Leg = { seg: number; name: string; far: number; oneway: 1 | -1 | 0 | null; endsHere: 'first' | 'last' }
type Corner = { node: number; borough: Borough; legs: Leg[] }
const corners = new Map<number, Corner>()
ds.segments.forEach((s) => {
  if (!s || s.oneway === null || !s.name) return
  const b = boroughOf.get(s.id)
  for (const end of ['first', 'last'] as const) {
    const node = end === 'first' ? s.nodes[0] : s.nodes[s.nodes.length - 1]
    // The point a step along the block, for the block's bearing at this corner.
    const far = end === 'first' ? s.nodes[1] : s.nodes[s.nodes.length - 2]
    let c = corners.get(node)
    if (!c) corners.set(node, (c = { node, borough: b ?? 'brooklyn', legs: [] }))
    if (b) c.borough = b
    c.legs.push({ seg: s.id, name: s.name, far, oneway: s.oneway, endsHere: end })
  }
})
type Crossing = { a: string; b: string; ta: string[]; tb: string[]; corner: Corner }
const crossings = new Map<Borough, Crossing[]>()
for (const c of corners.values()) {
  const names = [...new Set(c.legs.map((l) => l.name))].sort()
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++) {
      let list = crossings.get(c.borough)
      if (!list) crossings.set(c.borough, (list = []))
      list.push({ a: names[i], b: names[j], ta: streetTokens(names[i]), tb: streetTokens(names[j]), corner: c })
    }
}

/** Compass bearing from p to q, in degrees. */
function bearing(p: LngLat, q: LngLat): number {
  const dx = (q[0] - p[0]) * Math.cos((p[1] * Math.PI) / 180)
  const dy = q[1] - p[1]
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
}
const angleOff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

type Camera = {
  kind: string
  borough: Borough | null
  text: string
  dir: string | null
  tickets: number
  at?: LngLat
  corner?: string
  /** The block a car is on as it drives toward the camera's corner, and how far its bearing is off the ticket's. */
  segment?: number
  offDeg?: number
  /** The matched block is one-way against the ticket's direction. */
  againstOneway?: boolean
}

const cameras: Camera[] = []
for (const [code, kind] of Object.entries(KINDS)) {
  const rows = await fetchKind(code)
  const byText = new Map<string, Camera>()
  for (const r of rows) {
    const borough = COUNTY[r.violation_county ?? ''] ?? null
    const text = locationText(r)
    const key = `${borough}|${text}`
    const cam = byText.get(key)
    if (cam) cam.tickets += Number(r.n)
    else byText.set(key, { kind, borough, text, dir: null, tickets: Number(r.n) })
  }
  for (const cam of byText.values()) {
    if (cam.tickets < MIN_TICKETS) continue
    cameras.push(cam)
    const p = parse(cam.text)
    if (!p || !cam.borough) continue
    cam.dir = p.dir
    const qa = streetTokens(p.main)
    const qb = streetTokens(p.cross)
    // Every corner where the two streets meet with the best score: a divided street meets a cross street at two or
    // more nodes, one per roadway.
    let top = 0
    let best: { c: Crossing; mainIs: string }[] = []
    for (const c of crossings.get(cam.borough) ?? []) {
      const straight = Math.min(streetScore(qa, c.ta), streetScore(qb, c.tb))
      const flipped = Math.min(streetScore(qa, c.tb), streetScore(qb, c.ta))
      const score = Math.max(straight, flipped)
      if (score <= 0 || score < top) continue
      if (score > top) best = []
      top = score
      best.push({ c, mainIs: flipped > straight ? c.b : c.a })
    }
    if (!best.length) continue
    cam.at = ds.nodes[best[0].c.corner.node]
    cam.corner = `${best[0].c.a} & ${best[0].c.b}`
    if (!p.dir) continue
    // A car driving `dir` toward the corner is on a leg of the main street whose far end lies behind it. Legs a car
    // can drive that way win over legs one-way against it.
    let pick: { leg: Leg; off: number; corner: Corner; against: boolean } | null = null
    for (const { c, mainIs } of best)
      for (const leg of c.corner.legs) {
        if (leg.name !== mainIs) continue
        const travel = bearing(ds.nodes[leg.far], ds.nodes[c.corner.node])
        const off = angleOff(travel, HEADING[p.dir])
        const against = leg.oneway !== 0 && (leg.oneway === 1) !== (leg.endsHere === 'last')
        const cost = off + (against ? 90 : 0)
        if (!pick || cost < pick.off + (pick.against ? 90 : 0)) pick = { leg, off, corner: c.corner, against }
      }
    if (!pick) continue
    cam.at = ds.nodes[pick.corner.node]
    cam.segment = pick.leg.seg
    cam.offDeg = Math.round(pick.off)
    cam.againstOneway = pick.against
  }
}

// Summary per kind and borough.
const summary: Record<string, Record<string, Record<string, number>>> = {}
for (const c of cameras) {
  const k = (summary[c.kind] ??= {})
  for (const b of [c.borough ?? 'unknown', 'all']) {
    const s = (k[b] ??= { locations: 0, tickets: 0, corner: 0, direction: 0, within45deg: 0, againstOneway: 0 })
    s.locations++
    s.tickets += c.tickets
    if (c.at) s.corner++
    if (c.segment !== undefined) s.direction++
    if (c.offDeg !== undefined && c.offDeg <= 45) s.within45deg++
    if (c.againstOneway) s.againstOneway++
  }
}
console.log(JSON.stringify(summary, null, 1))
mkdirSync(OUT, { recursive: true })
writeFileSync(`${OUT}/cameras.json`, JSON.stringify({ dataset: DATASET, summary, cameras }, null, 1))
writeFileSync(
  `${OUT}/cameras.geojson`,
  JSON.stringify({
    type: 'FeatureCollection',
    features: cameras
      .filter((c) => c.at)
      .map((c) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c.at }, properties: { ...c, at: undefined } })),
  }),
)
