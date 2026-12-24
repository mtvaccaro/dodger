// Suspected traffic camera sites for the drive's heads-up (DODGER-252), written next to the street tiles as
// public/data/cameras/<tile>-<hash>.json and listed in coverage.json (`cameras`). The format is CameraTile in
// src/engine/cameras.ts. Runs at the end of `npm run build-data`, or on its own against the committed tiles, which is
// how to refresh it each month:
//   npm run build-cameras [-- --refresh]
//
// NYC publishes no list of camera locations. Two sources stand in:
// - Camera tickets in DOF's parking violations file (NYC Open Data, one dataset per fiscal year; FY2027 is pvqr-7yc4):
//   issuing agency V, codes 36 (school zone speed), 7 (red light) and 5 (bus lane). Each names the camera's travel
//   direction and cross street ("SB FLATBUSH AVE @ LAFAYETTE AVE"). Grouped by location, matched to the corner in the
//   tiles with the app's cross-street matcher, then to the block a car is on driving that way toward the corner.
//   camera-corrections.json holds hand-reviewed fixes for locations the rules below can't read.
// - DOT's bus lanes (ycrg-ses3: geometry, hours, direction, SBS routes), matched to blocks by position and bearing. A
//   lane counts as camera enforced when a fixed DOT camera sits on it, or when it carries a route on MTA's ACE list
//   (ki2b-sg5y, cameras on the buses), or when the buses' cameras wrote bus lane tickets at a stop beside it in the
//   last 60 days (kh8p-hcbm; longer windows time out). Either marks the whole lane: same street, hours and days.
// Every site is suspected: a camera shows up here only once its tickets reach the file (1 to 3 months), and a site is
// a block and a direction, not a pole. License plate readers aren't traffic enforcement and are left out.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CameraKind, CameraSite, CameraTile, LaneWindow } from '../../src/engine/cameras.ts'
import type { LngLat } from '../../src/engine/geo.ts'
import { streetScore, streetTokens } from '../../src/engine/places.ts'
import { segmentTile, type Coverage, type TileEntry } from '../../src/engine/tiles.ts'
import type { Borough, Dataset } from '../../src/engine/types.ts'
import { RAW_DIR, TILES_DIR } from './config.ts'

/** The fiscal year's parking violations dataset. Update each July (FY2028 gets a new id). */
export const TICKETS_DATASET = 'pvqr-7yc4'
/** Camera violation codes (DOF ncbg-6agr): fixed cameras that name a cross street. */
const KINDS: Record<string, CameraKind> = { '36': 'speed', '7': 'redLight', '5': 'busLane' }
/** A location with fewer tickets than this in the year is a typo or a one-off, not a camera. */
const MIN_TICKETS = 10
/**
 * A camera's ticket direction and the matched block may differ by this much; more and the match is dropped. Tickets
 * say only NB, EB, SB or WB, so a street running northeast can be either; past 67.5° it would have been named the next.
 */
const MAX_OFF_DEG = 67
const COUNTY: Record<string, Borough> = {
  BK: 'brooklyn',
  K: 'brooklyn',
  QN: 'queens',
  Q: 'queens',
  MN: 'manhattan',
  NY: 'manhattan',
  BX: 'bronx',
  ST: 'staten-island',
  R: 'staten-island',
}
const HEADING: Record<string, number> = { NB: 0, EB: 90, SB: 180, WB: 270 }
const KX = 84_300
const KY = 110_540

export type TicketRow = { kind: CameraKind; borough: Borough | null; text: string; tickets: number }
export type RawLane = {
  coords: LngLat[][]
  street?: string
  boro?: string
  hours?: string
  days?: string
  direction?: string
  routes: string[]
}
/** A bus stop where MTA's bus cameras (ACE) wrote bus lane tickets lately, and how many. */
export type AceStop = { at: LngLat; n: number }
export type CameraRaw = { tickets: TicketRow[]; lanes: RawLane[]; aceRoutes: string[]; aceStops: AceStop[] }

// ---------------------------------------------------------------------------------------------------------------
// Reading a ticket's location

/**
 * Spellings in the tickets that the street matcher doesn't know, as whole words: "UNION TPKE", "KINGS HWY",
 * "FT HAMILTON PKWY", "SO CONDUIT AVE".
 */
const WORDS: Record<string, string> = {
  TPKE: 'TURNPIKE',
  TPK: 'TURNPIKE',
  TRPK: 'TURNPIKE',
  TNPK: 'TURNPIKE',
  HWY: 'HIGHWAY',
  HWAY: 'HIGHWAY',
  EXPWY: 'EXPRESSWAY',
  EXPY: 'EXPRESSWAY',
  EXWY: 'EXPRESSWAY',
  FT: 'FORT',
  SO: 'SOUTH',
  NO: 'NORTH',
  BL: 'BLVD',
  BLV: 'BLVD',
  BVLD: 'BLVD',
  BOULEVARD: 'BLVD',
  PKY: 'PKWY',
  PKW: 'PKWY',
  CRES: 'CRESCENT',
  HTS: 'HEIGHTS',
  SVC: 'SERVICE',
  SVCRD: 'SERVICE RD',
  MT: 'MOUNT',
  FWY: 'FREEWAY',
  CT: 'COURT',
  LN: 'LANE',
  TER: 'TERRACE',
  FULTONMALL: 'FULTON MALL',
  BAYPKWY: 'BAY PKWY',
  BAYRIDGE: 'BAY RIDGE',
}

/**
 * Undo the tickets' run-together spellings: "158THST", "E84TH ST", "B140 ST", "N.CONDUIT", "BAY47TH". With `split`,
 * also a street type run onto a name ("MAINST", "LENOXRD"); that one is a guess ("FOREST" isn't "FORE ST"), so
 * matching tries without it first.
 */
export function tidy(text: string, split = false): string {
  let t = text
    .toUpperCase()
    .replace(/\./g, ' ')
    .replace(/\b(BAY|BEACH|B)(\d)/g, '$1 $2')
    .replace(/\b([NSEW])(\d)/g, '$1 $2')
    .replace(/(\d)(ST|ND|RD|TH)(ST|AVE?|PL|RD|DR|BLVD|PKWY)\b/g, '$1$2 $3')
    .replace(/\b(PKWY|AVE|ST|BLVD)([NSEW])\b/g, '$1 $2')
  if (split) t = t.replace(/([A-Z]{3,})(ST|AVE|RD|BLVD|PKWY)\b/g, '$1 $2')
  return (
    t
      .replace(/\s+/g, ' ')
      .trim()
      // "ST NICHOLAS PL", "ST MARKS PL": Saint, not Street, at the start of a name.
      .replace(/^ST (?=[A-Z]{3,})/, 'SAINT ')
      .replace(/\b[A-Z]+\b/g, (w) => WORDS[w] ?? w)
  )
}

export type Location = { dir: string | null; main: string; cross: string }

/**
 * "SB FLATBUSH AVE @ LAFAYETTE AVE" → { dir: 'SB', main, cross }. Also "BEACH CHANNEL DR (W/B) @ B 140TH ST". The
 * readings to try, best first: as written, then with run-together street types split off.
 */
export function parseLocation(text: string): Location[] {
  let t = text.toUpperCase()
  let dir: string | null = null
  const lead = /^(NB|SB|EB|WB)\b\s*/.exec(t)
  if (lead) {
    dir = lead[1]
    t = t.slice(lead[0].length)
  }
  const paren = /\(([NSEW])\/?B\)/.exec(t)
  if (paren && !dir) dir = `${paren[1]}B`
  t = t.replace(/\([^)]*\)/g, ' ')
  const parts = t.split('@')
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) return []
  const out: Location[] = []
  for (const split of [false, true]) {
    const loc = { dir, main: tidy(parts[0], split), cross: tidy(parts[1], split) }
    if (!out.some((l) => l.main === loc.main && l.cross === loc.cross)) out.push(loc)
  }
  return out
}

/** "AVE J", "AVENUE J": a Brooklyn or Queens lettered avenue, which the matcher would read as "J Avenue" or "West Avenue". */
const lettered = (s: string) => /^AVE(?:NUE)? ([A-Z])$/i.exec(s.trim())?.[1].toUpperCase() ?? null

/** How well a ticket's street names a street in the tiles: 0 for no match, higher for better. */
export function nameScore(query: string, name: string): number {
  const ql = lettered(query)
  const nl = lettered(name)
  if (ql || nl) return ql && ql === nl ? 10 : 0
  return streetScore(streetTokens(query), streetTokens(name))
}

// ---------------------------------------------------------------------------------------------------------------
// Corners and blocks

/** Compass bearing from p to q, in degrees. */
export function bearing(p: LngLat, q: LngLat): number {
  const dx = (q[0] - p[0]) * KX
  const dy = (q[1] - p[1]) * KY
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
}
export const angleOff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

type Leg = { seg: number; name: string; far: number; oneway: 1 | -1 | 0; endsHere: 'first' | 'last' }
type Corner = { node: number; borough: Borough; legs: Leg[] }
type Crossing = { a: string; b: string; corner: Corner }

/** Every corner of named drivable streets, by borough, with each pair of streets that meet there. */
export function cornerIndex(ds: Dataset): Map<Borough, Crossing[]> {
  const boroughOf = new Map<number, Borough>()
  for (const f of ds.blockFaces) if (f?.borough) boroughOf.set(f.segment, f.borough)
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
  const out = new Map<Borough, Crossing[]>()
  for (const c of corners.values()) {
    const names = [...new Set(c.legs.map((l) => l.name))].sort()
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        let list = out.get(c.borough)
        if (!list) out.set(c.borough, (list = []))
        list.push({ a: names[i], b: names[j], corner: c })
      }
  }
  return out
}

export type CameraMatch = {
  seg: number
  /** 1 when driving the camera's way runs along the segment's nodes. */
  dir: 1 | -1
  corner: string
  offDeg: number
}

/**
 * The block a camera watches: the corner where its two streets meet in its borough (the best name match; a divided
 * street meets a cross street at two or more corners), and of the main street's blocks into that corner, the one a car
 * driving the ticket's direction is on (or, failing that, leaving it). Null when the streets don't meet in the tiles,
 * the ticket has no direction, or no block that way is within MAX_OFF_DEG and legal to drive.
 */
export function matchCamera(ds: Dataset, crossings: Crossing[], loc: Location): CameraMatch | null {
  if (!loc.dir) return null
  const scores = new Map<string, number>()
  const score = (q: string, name: string) => {
    const k = `${q}|${name}`
    let s = scores.get(k)
    if (s === undefined) scores.set(k, (s = nameScore(q, name)))
    return s
  }
  let top = 0
  let best: { c: Crossing; mainIs: string }[] = []
  for (const c of crossings) {
    const straight = Math.min(score(loc.main, c.a), score(loc.cross, c.b))
    const flipped = Math.min(score(loc.main, c.b), score(loc.cross, c.a))
    const s = Math.max(straight, flipped)
    if (s <= 0 || s < top) continue
    if (s > top) best = []
    top = s
    best.push({ c, mainIs: flipped > straight ? c.b : c.a })
  }
  let pick: (CameraMatch & { cost: number }) | null = null
  for (const { c, mainIs } of best)
    for (const leg of c.corner.legs) {
      if (leg.name !== mainIs) continue
      // Driving toward the corner (the camera's usual place), or away from it, for a camera just past the corner,
      // which costs DEPART_COST more.
      for (const toward of [true, false]) {
        const travel = toward
          ? bearing(ds.nodes[leg.far], ds.nodes[c.corner.node])
          : bearing(ds.nodes[c.corner.node], ds.nodes[leg.far])
        const off = angleOff(travel, HEADING[loc.dir])
        // Toward the corner runs along the nodes when the corner is the segment's last node.
        const dir: 1 | -1 = (leg.endsHere === 'last') === toward ? 1 : -1
        if (leg.oneway !== 0 && leg.oneway !== dir) continue
        if (off > MAX_OFF_DEG) continue
        const cost = off + (toward ? 0 : DEPART_COST)
        if (!pick || cost < pick.cost)
          pick = { seg: leg.seg, dir, corner: `${c.a} & ${c.b}`, offDeg: Math.round(off), cost }
      }
    }
  if (!pick) return null
  const { cost: _, ...m } = pick
  return m
}

/** A block leaving the corner beats one approaching it only when it's this many degrees closer to the ticket's way. */
const DEPART_COST = 30

// ---------------------------------------------------------------------------------------------------------------
// Bus lanes

const DAY_RANGES: [RegExp, number][] = [
  [/MON-?SAT/, 0b1111110],
  [/MON-?FRI/, 0b0111110],
  [/7DAYS|DAYS\/WEEK|DAILY/, 0b1111111],
]

const minutes = (h: string, m: string | undefined, ap: string) =>
  ((Number(h) % 12) + (ap === 'PM' ? 12 : 0)) * 60 + Number(m ?? 0)

/**
 * DOT's free-text hours and days ("7AM-10AM/4PM-7PM", "7 AM - 10 AM, 2PM - 7 PM", "24 Hours"; "Mon - Fri",
 * "7 Days/Week") as lane windows. undefined: in force all the time (or no hours on file). null: can't read it.
 */
export function parseLaneHours(hours: string | undefined, days: string | undefined): LaneWindow[] | undefined | null {
  const h = (hours ?? '').toUpperCase().replace(/\s+/g, '')
  const d = (days ?? '').toUpperCase().replace(/\s+/g, '')
  const mask = DAY_RANGES.find(([re]) => re.test(d))?.[1] ?? (d ? null : 0b1111111)
  if (mask === null) return null
  if (!h || /^24H/.test(h)) return mask === 0b1111111 ? undefined : [[mask, 0, 0]]
  const out: LaneWindow[] = []
  for (const m of h.matchAll(/(\d{1,2})(?::(\d\d))?(AM|PM)-(\d{1,2})(?::(\d\d))?(AM|PM)/g))
    out.push([mask, minutes(m[1], m[2], m[3]), minutes(m[4], m[5], m[6])])
  return out.length ? out : null
}

/** "M14 A", "B44+", "SIM1/SIM1C" → "M14", "B44", "SIM1": the route, without its SBS or branch letters. */
export const routeBase = (r: string) => /^([A-Z]+)\s*(\d+)/.exec(r.toUpperCase().trim())?.slice(1).join('') ?? null

type LanePiece = { lane: number; a: LngLat; b: LngLat; bearing: number }
const CELL_M = 50

/** Distance in meters from p to the segment a–b. */
function distToPiece(p: LngLat, a: LngLat, b: LngLat): number {
  const ax = (a[0] - p[0]) * KX
  const ay = (a[1] - p[1]) * KY
  const bx = (b[0] - p[0]) * KX
  const by = (b[1] - p[1]) * KY
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0
  return Math.hypot(ax + t * dx, ay + t * dy)
}

/** The point halfway along a polyline. */
function halfway(pts: LngLat[]): LngLat {
  const len = (a: LngLat, b: LngLat) => Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY)
  let left = pts.slice(1).reduce((t, p, i) => t + len(pts[i], p), 0) / 2
  for (let i = 1; i < pts.length; i++) {
    const l = len(pts[i - 1], pts[i])
    if (l >= left && l > 0) {
      const t = left / l
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]
    }
    left -= l
  }
  return pts[0]
}

/** How close a block's middle must be to a bus lane's line, in meters, and how parallel. */
const LANE_NEAR_M = 15
const LANE_MAX_DEG = 25

/**
 * Which lane, if any, runs along each drivable block: the nearest lane line within LANE_NEAR_M of the block's middle,
 * running within LANE_MAX_DEG of the block's bearing (either way), preferring one whose street name matches.
 */
export function matchLanes(ds: Dataset, lanes: RawLane[]): Map<number, number> {
  const grid = new Map<string, LanePiece[]>()
  const cell = (p: LngLat) => [Math.floor((p[0] * KX) / CELL_M), Math.floor((p[1] * KY) / CELL_M)]
  lanes.forEach((lane, i) => {
    for (const line of lane.coords)
      for (let k = 1; k < line.length; k++) {
        const a = line[k - 1]
        const b = line[k]
        const piece = { lane: i, a, b, bearing: bearing(a, b) }
        const [x0, y0] = cell(a)
        const [x1, y1] = cell(b)
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
          for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
            const key = `${x}_${y}`
            const list = grid.get(key)
            if (list) list.push(piece)
            else grid.set(key, [piece])
          }
      }
  })
  const out = new Map<number, number>()
  ds.segments.forEach((s) => {
    if (!s || s.oneway === null) return
    const pts = s.nodes.map((n) => ds.nodes[n])
    const mid = halfway(pts)
    const b = bearing(pts[0], pts[pts.length - 1])
    const [cx, cy] = cell(mid)
    let best: { lane: number; d: number } | null = null
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (const p of grid.get(`${x}_${y}`) ?? []) {
          const off = angleOff(b, p.bearing)
          if (Math.min(off, 180 - off) > LANE_MAX_DEG) continue
          // A name that matches counts as 10 m closer, so a service road beside the lane loses to the street itself.
          const near = distToPiece(mid, p.a, p.b)
          if (near > LANE_NEAR_M) continue
          const street = lanes[p.lane].street
          const d = near - (street && s.name && nameScore(tidy(street), s.name) > 0 ? 10 : 0)
          if (!best || d < best.d) best = { lane: p.lane, d }
        }
    if (best) out.set(s.id, best.lane)
  })
  return out
}

/** A stop with at least this many recent bus lane tickets counts, this close to a lane's line. */
const ACE_MIN_TICKETS = 3
const ACE_NEAR_M = 40

/**
 * Which lanes MTA's bus cameras cover: a lane listing a route on the ACE list, or one with a stop beside it where the
 * cameras wrote bus lane tickets. Either marks every lane row of the same street, borough, hours and days, since DOT
 * lists a lane one block at a time and stops are a few blocks apart.
 */
export function aceLanes(lanes: RawLane[], aceRoutes: Set<string | null>, stops: AceStop[]): boolean[] {
  const group = (l: RawLane) => `${l.boro}|${l.street}|${l.hours}|${l.days}`
  const hit = new Set<string>()
  const busy = stops.filter((s) => s.n >= ACE_MIN_TICKETS)
  lanes.forEach((l) => {
    if (hit.has(group(l))) return
    const listed = l.routes.some((r) => aceRoutes.has(routeBase(r)))
    const ticketed =
      !listed &&
      busy.some((st) =>
        l.coords.some((line) => line.some((p, k) => k > 0 && distToPiece(st.at, line[k - 1], p) <= ACE_NEAR_M)),
      )
    if (listed || ticketed) hit.add(group(l))
  })
  return lanes.map((l) => hit.has(group(l)))
}

// ---------------------------------------------------------------------------------------------------------------
// Putting it together

export type Corrections = {
  /** "<borough>|<ticket text>" → the location as it should read ("SB ADAM CLAYTON POWELL JR BLVD @ W 125TH ST"), or null to drop it. */
  locations: Record<string, string | null>
}

export type CameraReport = Record<
  CameraKind,
  { locations: number; tickets: number; matched: number; sites: number }
> & {
  lanes: { rows: number; unreadableHours: number; blocks: number; enforcedBlocks: number; aceStops: number }
  unmatched: TicketRow[]
}

/** The borough's streets next to each borough's, for a ticket written in one borough on a street in the next. */
const NEXT: Record<Borough, Borough[]> = {
  brooklyn: ['queens', 'staten-island'],
  queens: ['brooklyn', 'bronx', 'manhattan'],
  bronx: ['manhattan', 'queens'],
  manhattan: ['bronx', 'queens'],
  'staten-island': ['brooklyn'],
}

/** The first reading of a ticket that matches, in its own borough, then in the boroughs next to it. */
export function findCamera(
  ds: Dataset,
  crossings: Map<Borough, Crossing[]>,
  borough: Borough,
  locs: Location[],
): CameraMatch | null {
  for (const b of [borough, ...NEXT[borough]])
    for (const loc of locs) {
      const m = matchCamera(ds, crossings.get(b) ?? [], loc)
      if (m) return m
    }
  return null
}

/** Every suspected camera site in the dataset, one per block, direction and kind, with a report on what matched. */
export function cameraSites(
  ds: Dataset,
  raw: CameraRaw,
  corrections: Corrections,
): { sites: CameraSite[]; report: CameraReport } {
  const crossings = cornerIndex(ds)
  const empty = () => ({ locations: 0, tickets: 0, matched: 0, sites: 0 })
  const report: CameraReport = {
    speed: empty(),
    redLight: empty(),
    busLane: empty(),
    lanes: { rows: raw.lanes.length, unreadableHours: 0, blocks: 0, enforcedBlocks: 0, aceStops: raw.aceStops.length },
    unmatched: [],
  }
  const byKey = new Map<string, CameraSite>()
  const fixedLane: { seg: number; dir: 1 | -1 }[] = []
  for (const row of raw.tickets) {
    if (row.tickets < MIN_TICKETS) continue
    const r = report[row.kind]
    r.locations++
    r.tickets += row.tickets
    const fix = corrections.locations[`${row.borough}|${row.text}`]
    if (fix === null) continue
    const m = row.borough ? findCamera(ds, crossings, row.borough, parseLocation(fix ?? row.text)) : null
    if (!m) {
      report.unmatched.push(row)
      continue
    }
    r.matched++
    if (row.kind === 'busLane') {
      fixedLane.push({ seg: m.seg, dir: m.dir })
      continue
    }
    const key = `${m.seg}|${m.dir}|${row.kind}`
    if (!byKey.has(key)) byKey.set(key, { seg: m.seg, dir: m.dir, kind: row.kind })
  }

  // Bus lanes: hours per lane, which lanes the cameras cover, and the block each lane runs along.
  const ace = new Set(raw.aceRoutes.map(routeBase).filter(Boolean))
  const hours = raw.lanes.map((l) => {
    const h = parseLaneHours(l.hours, l.days)
    if (h === null) report.lanes.unreadableHours++
    return h
  })
  const onAce = aceLanes(raw.lanes, ace, raw.aceStops)
  const laneOf = matchLanes(ds, raw.lanes)
  report.lanes.blocks = laneOf.size
  const laneDir = (seg: number, lane: RawLane): 1 | -1 | 0 => {
    const s = ds.segments[seg]
    if (s.oneway === 1 || s.oneway === -1) return s.oneway
    const heading = HEADING[lane.direction?.toUpperCase().trim() ?? '']
    if (heading === undefined) return 0
    const b = bearing(ds.nodes[s.nodes[0]], ds.nodes[s.nodes[s.nodes.length - 1]])
    const off = angleOff(b, heading)
    return off <= 60 ? 1 : off >= 120 ? -1 : 0
  }
  const fixedOn = new Set(fixedLane.map((f) => f.seg))
  for (const [seg, i] of laneOf) {
    const h = hours[i]
    // A lane whose hours can't be read is left out: a heads-up at the wrong time is worse than none.
    if (h === null) continue
    const fixed = fixedOn.has(seg)
    if (!fixed && !onAce[i]) continue
    report.lanes.enforcedBlocks++
    const dir = laneDir(seg, raw.lanes[i])
    byKey.set(`${seg}|${dir}|busLane`, {
      seg,
      dir,
      kind: 'busLane',
      ...(h ? { hours: h } : {}),
      ...(fixed ? { fixed: true } : {}),
    })
  }
  // A fixed bus lane camera on a block with no lane on file: the camera says there is one, hours unknown.
  for (const f of fixedLane)
    if (!laneOf.has(f.seg))
      byKey.set(`${f.seg}|${f.dir}|busLane`, { seg: f.seg, dir: f.dir, kind: 'busLane', fixed: true })

  const sites = [...byKey.values()].sort((a, b) => a.seg - b.seg || a.dir - b.dir || (a.kind < b.kind ? -1 : 1))
  for (const s of sites) report[s.kind].sites++
  return { sites, report }
}

/** Sites split into the street tiles: each goes with its segment. */
export function cameraTiles(ds: Dataset, sites: CameraSite[]): Map<string, CameraTile> {
  const out = new Map<string, CameraTile>()
  for (const s of sites) {
    const sg = ds.segments[s.seg]
    if (!sg) continue
    const key = segmentTile(ds, sg)
    let t = out.get(key)
    if (!t) out.set(key, (t = { version: 1, key, sites: [] }))
    t.sites.push(s)
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Downloads

const UA = { 'User-Agent': 'dodger-build-data' }
const rawFile = (name: string) => join(fileURLToPath(RAW_DIR), 'cameras', name)

async function cached<T>(name: string, load: () => Promise<T>, refresh: boolean): Promise<T> {
  const file = rawFile(name)
  mkdirSync(join(fileURLToPath(RAW_DIR), 'cameras'), { recursive: true })
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as T
  console.log(`fetching ${name}…`)
  const data = await load()
  writeFileSync(file, JSON.stringify(data))
  return data
}

async function getJson<T>(url: string, timeoutMs?: number): Promise<T> {
  const res = await fetch(url, { headers: UA, ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
  return (await res.json()) as T
}

/** street_name is cut at 20 characters and the rest runs on in intersecting_street. */
function locationText(r: { street_name?: string; intersecting_street?: string }): string {
  const a = r.street_name ?? ''
  const b = r.intersecting_street ?? ''
  return (a.length >= 20 ? a + b : `${a} ${b}`).replace(/\s+/g, ' ').trim()
}

export async function fetchCameraRaw(refresh = false): Promise<CameraRaw> {
  const tickets = await cached(
    `tickets-${TICKETS_DATASET}.json`,
    async () => {
      const rows: TicketRow[] = []
      for (const [code, kind] of Object.entries(KINDS)) {
        const q = new URLSearchParams({
          $select: 'violation_county,street_name,intersecting_street,count(*) as n',
          $where: `violation_code='${code}' and issuing_agency='V'`,
          $group: 'violation_county,street_name,intersecting_street',
          $limit: '50000',
        })
        type Row = { violation_county?: string; street_name?: string; intersecting_street?: string; n: string }
        const got = await getJson<Row[]>(`https://data.cityofnewyork.us/resource/${TICKETS_DATASET}.json?${q}`)
        const byText = new Map<string, TicketRow>()
        for (const r of got) {
          const borough = COUNTY[r.violation_county ?? ''] ?? null
          const text = locationText(r)
          const key = `${borough}|${text}`
          const row = byText.get(key)
          if (row) row.tickets += Number(r.n)
          else byText.set(key, { kind, borough, text, tickets: Number(r.n) })
        }
        rows.push(...[...byText.values()].filter((r) => r.tickets >= MIN_TICKETS))
      }
      return { dataset: TICKETS_DATASET, rows }
    },
    refresh,
  )
  const lanes = await cached(
    'bus-lanes.json',
    async () => {
      type Row = {
        the_geom?: { coordinates: LngLat[][] }
        street?: string
        boro?: string
        hours?: string
        days?: string
        direction?: string
        sbs_route1?: string
        sbs_route2?: string
        sbs_route3?: string
      }
      const q = new URLSearchParams({ $limit: '50000' })
      const rows = await getJson<Row[]>(`https://data.cityofnewyork.us/resource/ycrg-ses3.json?${q}`)
      return rows
        .filter((r) => r.the_geom)
        .map((r): RawLane => ({
          coords: r.the_geom!.coordinates,
          street: r.street,
          boro: r.boro,
          hours: r.hours,
          days: r.days,
          direction: r.direction,
          routes: [r.sbs_route1, r.sbs_route2, r.sbs_route3].filter((x): x is string => !!x),
        }))
    },
    refresh,
  )
  const aceRoutes = await cached(
    'ace-routes.json',
    async () =>
      (await getJson<{ route: string }[]>('https://data.ny.gov/resource/ki2b-sg5y.json?$limit=1000')).map(
        (r) => r.route,
      ),
    refresh,
  )
  // Kept by the day it was fetched: the window moves.
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10)
  const aceStops = await cached(
    'ace-stops.json',
    async () => {
      const q = new URLSearchParams({
        $select: 'stop_id,bus_stop_latitude,bus_stop_longitude,count(*) as n',
        $where: `violation_type='MOBILE BUS LANE' and first_occurrence>'${since}'`,
        $group: 'stop_id,bus_stop_latitude,bus_stop_longitude',
        $limit: '50000',
      })
      type Row = { bus_stop_latitude?: string; bus_stop_longitude?: string; n: string }
      try {
        const rows = await getJson<Row[]>(`https://data.ny.gov/resource/kh8p-hcbm.json?${q}`, 120_000)
        return rows
          .filter((r) => r.bus_stop_latitude && r.bus_stop_longitude)
          .map((r): AceStop => ({ at: [Number(r.bus_stop_longitude), Number(r.bus_stop_latitude)], n: Number(r.n) }))
      } catch (e) {
        // The ACE routes list still marks the lanes it names.
        console.warn(`ACE bus lane tickets not fetched (${String(e)}): lanes on ACE routes only`)
        return []
      }
    },
    refresh,
  )
  return { tickets: tickets.rows, lanes, aceRoutes, aceStops }
}

export function readCorrections(): Corrections {
  return JSON.parse(readFileSync(new URL('./camera-corrections.json', import.meta.url), 'utf8')) as Corrections
}

/**
 * Build the camera sites for `ds` and write them under `outDir`/cameras, adding them to its coverage.json. Call after
 * the street tiles are written: segment numbers have to be the tiles'.
 */
export async function writeCameras(
  ds: Dataset,
  outDir = fileURLToPath(TILES_DIR),
  refresh = false,
): Promise<CameraReport> {
  const raw = await fetchCameraRaw(refresh)
  const { sites, report } = cameraSites(ds, raw, readCorrections())
  const dir = join(outDir, 'cameras')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const entries: TileEntry[] = []
  for (const [key, tile] of [...cameraTiles(ds, sites)].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const json = JSON.stringify(tile)
    const file = `${key}-${createHash('sha256').update(json).digest('hex').slice(0, 8)}.json`
    writeFileSync(join(dir, file), json)
    entries.push({ key, file, bytes: json.length })
  }
  const covFile = join(outDir, 'coverage.json')
  const cov = JSON.parse(readFileSync(covFile, 'utf8')) as Coverage
  cov.cameras = entries
  cov.camerasFrom = { tickets: TICKETS_DATASET, builtAt: new Date().toISOString().slice(0, 10) }
  writeFileSync(covFile, JSON.stringify(cov))
  const pct = (a: number, b: number) => `${b ? Math.round((a / b) * 100) : 0}%`
  for (const k of ['speed', 'redLight', 'busLane'] as const) {
    const r = report[k]
    console.log(
      `cameras ${k}: ${r.locations} locations (${r.tickets} tickets), ${r.matched} matched (${pct(r.matched, r.locations)}), ${r.sites} sites`,
    )
  }
  const l = report.lanes
  console.log(
    `bus lanes: ${l.rows} rows (${l.unreadableHours} with unreadable hours), on ${l.blocks} blocks, ${l.enforcedBlocks} camera enforced; ${l.aceStops} stops with ACE bus lane tickets`,
  )
  console.log(
    `wrote ${entries.length} camera tiles to ${dir}, ${(entries.reduce((t, e) => t + e.bytes, 0) / 1024).toFixed(0)} KB in all`,
  )
  console.log('unmatched, most tickets first:')
  for (const r of [...report.unmatched].sort((a, b) => b.tickets - a.tickets).slice(0, 40))
    console.log(`  ${r.kind} ${r.borough} x${r.tickets}: ${r.text}`)
  return report
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { readTiles } = await import('./tiles.ts')
  await writeCameras(readTiles(), undefined, process.argv.includes('--refresh'))
}
