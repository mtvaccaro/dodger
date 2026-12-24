import { haversineMeters, type LngLat } from '../../src/engine/geo.ts'
import { parseSign } from '../../src/engine/signs.ts'
import type {
  BlockFace,
  Borough,
  BuildingKind,
  Dataset,
  DisqualifyReason,
  Rule,
  Scene,
  Segment,
  NoRulesKind,
  Side,
} from '../../src/engine/types.ts'
import { AREAS, EDGE_BUFFER_METERS, PAD_METERS, type Area } from './config.ts'
import { assignIds, renumber, renumberNodes, type PreviousIds } from './stableIds.ts'
import type { OsmElement, PlutoLot, RawSign, RawTree } from './fetch.ts'
import { areaIndex, bbox, statePlaneToLngLat } from './geo.ts'

const DRIVABLE = /^(primary|secondary|tertiary|residential|unclassified|living_street)$/
const WALK_ONLY = /^(footway|pedestrian|path|steps)$/
const HYDRANT_CLEAR_M = 2 * 4.572 // no parking within 15 ft on either side
const CORNER_CLEAR_M = 2 * 6 // crosswalk and corner clearance at each end
const CITIBIKE_M_PER_DOCK = 0.8
const MIN_USABLE_M = 6 // shorter than one parked car
const NO_ARROW_ZONE_M = 5 // half-width assumed for an anytime sign with no arrow
const FT = 0.3048
const WHOLE_FACE_SHARE = 0.85 // a rule covering this much of a face is treated as covering all of it

/** Normalize NYC DOT and OSM street names to one form: "5 AVENUE" and "5th Avenue" -> "5 AVE". */
export function normName(name: string): string {
  return name
    .toUpperCase()
    .replace(/['.]/g, '')
    .replace(/\bSAINT\b/g, 'ST')
    .replace(/\b(\d+)(ST|ND|RD|TH)\b/g, '$1')
    .replace(/\bAVENUE\b/g, 'AVE')
    .replace(/\bSTREET\b/g, 'ST')
    .replace(/\bPLACE\b/g, 'PL')
    .replace(/\bWEST\b/g, 'W')
    .replace(/\bEAST\b/g, 'E')
    .replace(/\s+/g, ' ')
    .trim()
}

// Local planar projection in meters around NYC; good to about 1% from the Rockaways to Riverdale.
const LAT0 = 40.669
const KX = 111_320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110_540
const toXY = (p: LngLat): [number, number] => [p[0] * KX, p[1] * KY]

/** Why a face has no usable rule: no signs at all, a sign we can't read, or only partial anytime zones. */
export type NoSignKind = 'zero' | 'unparsed' | 'anytimeOnly'
/** Why a face with no signs on file still isn't offered. null = it's offered as an unsigned curb. */
export type Exclusion =
  | 'structure'
  | 'osmNoParking'
  | 'median'
  | 'arterial'
  | 'noFrontage'
  | 'short'
  | 'snapping'
  | NoSignKind
  | null

/** Exclusions that mean the curb isn't one anyone parks on, as opposed to one whose signs we lack. */
const NOT_PARKING = new Set<Exclusion>(['structure', 'osmNoParking', 'median', 'arterial', 'noFrontage', 'short'])

type TaggedSegment = Segment & { tags?: Record<string, string> }

type Snap = { seg: number; dist: number; side: Side; along: number; dir: [number, number]; offset: [number, number] }

const COMPASS: Record<string, [number, number]> = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] }

/** Which way along the segment a sign's arrow points: toward the segment's end (fwd), start (back), both, or none. */
function arrowOf(sign: RawSign, dir: [number, number]): 'both' | 'fwd' | 'back' | 'none' {
  const text = sign.sign_description ?? ''
  if (/<->/.test(text)) return 'both'
  const compass = sign.arrow_direction?.[0]
  const c = compass ? COMPASS[compass] : undefined
  if (c) return c[0] * dir[0] + c[1] * dir[1] >= 0 ? 'fwd' : 'back'
  if (/-->|<--|ARROW/.test(text)) return 'both' // arrow without a recorded direction: assume the whole span between neighbors
  return 'none'
}

/** A street mapped as drivable but closed to cars: a pedestrian mall, a private drive, a plaza. */
const closedToCars = (tags: Record<string, string>) =>
  /^(no|private)$/.test(tags.motor_vehicle ?? tags.motorcar ?? tags.vehicle ?? tags.access ?? '')

/** Distance in meters from `p` to the nearest edge of `poly`. */
export function distToEdge(p: LngLat, poly: LngLat[]): number {
  const [px, py] = toXY(p)
  let best = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = toXY(poly[j])
    const [bx, by] = toXY(poly[i])
    const dx = bx - ax
    const dy = by - ay
    const l2 = dx * dx + dy * dy
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)))
  }
  return best
}

/**
 * OSM often splits one block into several ways (a lane or tag change mid-block). Join drivable pieces that meet
 * end to end with nothing else at the joint, the same name and the same one-way rule, then renumber ids.
 */
function mergeContinuations(segments: Segment[]) {
  const live = new Set(segments.filter((sg) => sg.oneway !== null).map((sg) => sg.id))
  const ends = new Map<number, Set<number>>()
  const touch = (node: number, id: number) => {
    if (!ends.has(node)) ends.set(node, new Set())
    ends.get(node)!.add(id)
  }
  for (const sg of segments) if (sg.oneway !== null) for (const n of sg.nodes) touch(n, sg.id)

  let merged = true
  while (merged) {
    merged = false
    for (const id of live) {
      const a = segments[id]
      const joint = a.nodes.at(-1)!
      const at = [...ends.get(joint)!].filter((x) => x !== id)
      if (at.length !== 1) continue
      const b = segments[at[0]]
      if (!live.has(b.id) || b.name !== a.name || b.oneway !== a.oneway) continue
      let bNodes: number[]
      if (b.nodes[0] === joint) bNodes = b.nodes
      else if (a.oneway === 0 && b.nodes.at(-1) === joint) bNodes = [...b.nodes].reverse()
      else continue
      if (bNodes.at(-1) === a.nodes[0]) continue // closed loop
      a.nodes = [...a.nodes, ...bNodes.slice(1)]
      a.lengthM = Math.round((a.lengthM + b.lengthM) * 10) / 10
      for (const n of b.nodes) {
        ends.get(n)!.delete(b.id)
        touch(n, a.id)
      }
      live.delete(b.id)
      b.oneway = null
      b.nodes = []
      merged = true
    }
  }
  const kept = segments.filter((sg) => sg.nodes.length >= 2)
  segments.length = 0
  kept.forEach((sg, i) => segments.push({ ...sg, id: i }))
}

export function compile(
  raw: {
    signs: RawSign[]
    hydrants: Record<string, string>[]
    pluto: PlutoLot[]
    trees: RawTree[]
    citibike: { lat: number; lon: number; capacity: number }[]
    osm: OsmElement[]
  },
  /** The previous build's segments, so segment numbers carry over (stableIds.ts). */
  previous: PreviousIds | null = null,
  /** The boroughs to cover (config.ts). */
  areas: Area[] = AREAS,
) {
  const covered = areaIndex(areas.flatMap((a) => a.rings))
  const boroughs = areas.map((a) => ({ id: a.id as Borough, area: areaIndex(a.rings) }))
  /** Inside a covered borough, or on one of the edge streets that run along one. */
  const inArea = (p: LngLat) => covered.contains(p) || covered.nearEdge(p, EDGE_BUFFER_METERS)
  const [w, s, e, n] = bbox(covered.rings.flat(), PAD_METERS)
  const inPad = (p: LngLat) => p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n

  // ---- OSM -> segments ----------------------------------------------------
  const osmNodes = new Map<number, LngLat>()
  for (const el of raw.osm) if (el.type === 'node') osmNodes.set(el.id, [el.lon, el.lat])
  const ways = raw.osm.filter(
    (el): el is Extract<OsmElement, { type: 'way' }> =>
      el.type === 'way' &&
      !!el.tags?.highway &&
      (WALK_ONLY.test(el.tags.highway) || (DRIVABLE.test(el.tags.highway) && !closedToCars(el.tags))),
  )
  const driveUse = new Map<number, number>()
  for (const wy of ways) {
    if (!DRIVABLE.test(wy.tags!.highway)) continue
    for (const id of new Set(wy.nodes)) driveUse.set(id, (driveUse.get(id) ?? 0) + 1)
  }

  const nodeIndex = new Map<number, number>()
  const nodes: LngLat[] = []
  const idx = (osmId: number) => {
    let i = nodeIndex.get(osmId)
    if (i === undefined) {
      i = nodes.length
      nodeIndex.set(osmId, i)
      const p = osmNodes.get(osmId)!
      nodes.push([Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6])
    }
    return i
  }

  const segments: Segment[] = []
  for (const wy of ways) {
    const tags = wy.tags!
    const drivable = DRIVABLE.test(tags.highway)
    const oneway: Segment['oneway'] = !drivable
      ? null
      : tags.oneway === 'yes' || tags.oneway === '1'
        ? 1
        : tags.oneway === '-1'
          ? -1
          : 0
    let run: number[] = [wy.nodes[0]]
    const flush = () => {
      if (run.length < 2) return
      const pts = run.map((id) => osmNodes.get(id)!)
      const mid = pts[Math.floor(pts.length / 2)]
      if (!inPad(mid)) return
      let len = 0
      for (let i = 1; i < pts.length; i++) len += haversineMeters(pts[i - 1], pts[i])
      // Store reversed one-ways (-1) forward so every one-way segment runs in its legal direction.
      const ordered = oneway === -1 ? [...run].reverse() : run
      segments.push({
        id: segments.length,
        name: tags.name ?? '',
        nodes: ordered.map(idx),
        lengthM: Math.round(len * 10) / 10,
        oneway: oneway === -1 ? 1 : oneway,
        tags,
      } as TaggedSegment)
    }
    for (let i = 1; i < wy.nodes.length; i++) {
      run.push(wy.nodes[i])
      const isLast = i === wy.nodes.length - 1
      // Drivable ways split at drivable intersections; walk-only ways stay whole.
      if (!isLast && drivable && (driveUse.get(wy.nodes[i]) ?? 0) > 1) {
        flush()
        run = [wy.nodes[i]]
      }
    }
    flush()
  }

  mergeContinuations(segments)
  // Segment numbers carry over from the previous build; until the end, segments are worked on by index.
  const numbering = assignIds(segments as TaggedSegment[], nodes, previous)
  // OSM tags ride along through merging for the unsigned-curb checks, then come off: the app doesn't need them.
  const segTags = segments.map((sg) => (sg as TaggedSegment).tags ?? {})
  for (const sg of segments) delete (sg as TaggedSegment).tags

  // ---- snapping ------------------------------------------------------------
  const segXY = segments.map((sg) => sg.nodes.map((i) => toXY(nodes[i])))
  const byName = new Map<string, number[]>()
  for (const sg of segments) {
    if (sg.oneway === null || !sg.name) continue
    const k = normName(sg.name)
    const list = byName.get(k)
    if (list) list.push(sg.id)
    else byName.set(k, [sg.id])
  }
  // Named drivable segments on a 50 m grid, so a snap with no street name looks only near the point, not across a borough.
  const CELL = 50
  const grid = new Map<string, number[]>()
  for (const sg of segments) {
    if (sg.oneway === null || !sg.name) continue
    const xs = segXY[sg.id].map((q) => q[0])
    const ys = segXY[sg.id].map((q) => q[1])
    for (let cx = Math.floor(Math.min(...xs) / CELL); cx <= Math.floor(Math.max(...xs) / CELL); cx++)
      for (let cy = Math.floor(Math.min(...ys) / CELL); cy <= Math.floor(Math.max(...ys) / CELL); cy++) {
        const k = `${cx},${cy}`
        const list = grid.get(k)
        if (list) list.push(sg.id)
        else grid.set(k, [sg.id])
      }
  }
  /** Any named drivable segment: stands for the candidates within the snap distance of the point. */
  const allDrivable = 'near' as const
  function nearDrivable(p: LngLat, r: number): number[] {
    const [px, py] = toXY(p)
    const out = new Set<number>()
    for (let cx = Math.floor((px - r) / CELL); cx <= Math.floor((px + r) / CELL); cx++)
      for (let cy = Math.floor((py - r) / CELL); cy <= Math.floor((py + r) / CELL); cy++)
        for (const id of grid.get(`${cx},${cy}`) ?? []) out.add(id)
    return [...out]
  }

  /** Segments of this street near the point. Numbered names repeat across boroughs ("35 ST"), so ask the grid first. */
  function namedNear(p: LngLat, street: string, r: number): number[] {
    const k = normName(street)
    if (!byName.has(k)) return []
    return nearDrivable(p, r).filter((id) => normName(segments[id].name) === k)
  }

  /** Nearest point on each candidate segment within maxDist, closest first. */
  function snapAll(p: LngLat, among: number[] | typeof allDrivable, maxDist: number): Snap[] {
    const candidates = among === allDrivable ? nearDrivable(p, maxDist) : among
    const [px, py] = toXY(p)
    const out: Snap[] = []
    for (const id of candidates) {
      let best: Snap | null = null
      const pts = segXY[id]
      let walked = 0
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1]
        const [bx, by] = pts[i]
        const dx = bx - ax
        const dy = by - ay
        const l2 = dx * dx + dy * dy
        const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
        const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
        if (d <= maxDist && (!best || d < best.dist)) {
          const cross = dx * (py - ay) - dy * (px - ax)
          best = {
            seg: id,
            dist: d,
            side: cross > 0 ? 'L' : 'R',
            along: walked + t * Math.sqrt(l2),
            dir: [dx, dy],
            offset: [ax + t * dx - px, ay + t * dy - py],
          }
        }
        walked += Math.sqrt(l2)
      }
      if (best) out.push(best)
    }
    return out.sort((a, b) => a.dist - b.dist)
  }
  const snap = (p: LngLat, among: number[] | typeof allDrivable, maxDist: number) => snapAll(p, among, maxDist)[0] ?? null

  /**
   * DOT sign coordinates sit on the street centerline, so the curb comes from the sign's compass side.
   * On divided roads (two one-way carriageways) prefer the carriageway lying in that compass direction.
   */
  function snapSign(p: LngLat, street: string | undefined, compass: string | undefined): Snap | null {
    const c = compass ? COMPASS[compass] : undefined
    const named = street ? snapAll(p, namedNear(p, street, 30), 30) : []
    const hits = named.length ? named : snapAll(p, allDrivable, 12)
    if (!hits.length) return null
    if (!c) return hits[0]
    const toward = hits.filter((h) => h.dist > 3 && h.offset[0] * c[0] + h.offset[1] * c[1] > 0)
    const pick = hits[0].dist <= 3 || !toward.length ? hits[0] : toward[0]
    // Left normal of the travel direction is (-dy, dx).
    const leftDot = -pick.dir[1] * c[0] + pick.dir[0] * c[1]
    return { ...pick, side: leftDot > 0 ? 'L' : 'R' }
  }
  const snapNamed = (p: LngLat, street: string | undefined, maxNamed: number, maxAny: number) =>
    (street && snap(p, namedNear(p, street, maxNamed), maxNamed)) || snap(p, allDrivable, maxAny)

  // ---- block-faces ---------------------------------------------------------
  type Zone = { along: number; arrow: 'both' | 'fwd' | 'back' | 'none'; kind: DisqualifyReason }
  type Acc = {
    signs: number
    hydrants: number
    bikeM: number
    units: number
    positions: number[]
    texts: string[]
    zones: Zone[]
    timed: { along: number; arrow: Zone['arrow']; rule: Rule }[]
  }
  const emptyAcc = (): Acc => ({
    signs: 0,
    hydrants: 0,
    bikeM: 0,
    units: 0,
    positions: [],
    texts: [],
    zones: [],
    timed: [],
  })
  const acc = new Map<string, Acc>()
  const face = (seg: number, side: Side) => {
    const k = `${seg}${side}`
    let a = acc.get(k)
    if (!a) acc.set(k, (a = emptyAcc()))
    return a
  }

  const stats = {
    signsInside: 0,
    signsSnapped: 0,
    signsUnparsed: 0,
    /** Of those, signs DOT lists with no words ("Description Not Available"): no data, but nothing to fix in the parser. */
    signsNoText: 0,
    unparsed: new Map<string, number>(),
    /** Every sign inside the area, for the per-neighborhood report. */
    signs: [] as { at: LngLat; status: 'snapped' | 'unsnapped' | 'unparsed' | 'ignored'; text: string }[],
    /** Sign texts on faces that have signs but no time-based rule, so they're marked noData. */
    noRuleTexts: new Map<string, number>(),
    /** Every face with no usable rule, why, and whether it can be offered as an unsigned curb. */
    noSign: [] as { id: string; kind: NoSignKind; exclude: Exclusion | null }[],
  }
  /** Parsed signs and where they snapped, to spot curbs whose own signs landed on another block. */
  const signHits = new Map<string, { p: LngLat; xy: [number, number]; compass: string | undefined; seg: number | null }[]>()
  for (const sign of raw.signs) {
    if (!sign.sign_x_coord || !sign.sign_y_coord) continue
    const p = statePlaneToLngLat(Number(sign.sign_x_coord), Number(sign.sign_y_coord))
    if (!inArea(p)) continue
    stats.signsInside++
    const text = sign.sign_description ?? ''
    const parsed = parseSign(sign.sign_description)
    if (parsed.status === 'ignored') {
      stats.signs.push({ at: p, status: 'ignored', text })
      continue
    }
    const hit = snapSign(p, sign.on_street, sign.side_of_street)
    if (parsed.status === 'unparsed') {
      stats.signsUnparsed++
      if (parsed.noText) stats.signsNoText++
      else stats.unparsed.set(text, (stats.unparsed.get(text) ?? 0) + 1)
      stats.signs.push({ at: p, status: 'unparsed', text })
      // A rule we can't read still governs its stretch of curb: block that stretch rather than call it legal.
      if (hit) {
        const f = face(hit.seg, hit.side)
        f.positions.push(hit.along)
        f.zones.push({ along: hit.along, arrow: arrowOf(sign, hit.dir), kind: 'noData' })
      }
      continue
    }
    stats.signs.push({ at: p, status: hit ? 'snapped' : 'unsnapped', text })
    if (sign.on_street) {
      const k = normName(sign.on_street)
      const hits = signHits.get(k)
      const h = { p, xy: toXY(p), compass: sign.side_of_street, seg: hit?.seg ?? null }
      if (hits) hits.push(h)
      else signHits.set(k, [h])
    }
    if (!hit) continue
    stats.signsSnapped++
    const f = face(hit.seg, hit.side)
    f.signs++
    f.positions.push(hit.along)
    f.texts.push(text)
    for (const r of parsed.rules) {
      if (r.anytime) {
        f.zones.push({ along: hit.along, arrow: arrowOf(sign, hit.dir), kind: r.kind as DisqualifyReason })
      } else {
        f.timed.push({ along: hit.along, arrow: arrowOf(sign, hit.dir), rule: r })
      }
    }
  }

  const scene: Scene = {
    version: 1,
    lots: [],
    kinds: ['row', 'apt', 'shop', 'other'],
    addresses: [],
    streets: [],
    trees: [],
    treeSpecies: [],
    hydrants: [],
    zones: [],
    zoneKinds: [],
  }
  const sideCode = (s: Side) => (s === 'L' ? 0 : 1)
  const r1 = (x: number) => Math.round(x * 10) / 10
  for (const h of raw.hydrants) {
    const p: LngLat = [Number(h.longitude), Number(h.latitude)]
    const hit = snap(p, allDrivable, 20)
    if (hit) scene.hydrants.push([hit.seg, sideCode(hit.side), r1(hit.along)])
    if (!inArea(p)) continue
    if (hit) face(hit.seg, hit.side).hydrants++
  }
  // Street trees stand in pits along the curb; snap each to its curb like a hydrant.
  for (const tr of raw.trees) {
    const p: LngLat = [Number(tr.longitude), Number(tr.latitude)]
    const hit = snap(p, allDrivable, 16)
    if (!hit) continue
    const name = tr.spc_common ?? ''
    let si = scene.treeSpecies.indexOf(name)
    if (si < 0) si = scene.treeSpecies.push(name) - 1
    scene.trees.push([hit.seg, sideCode(hit.side), r1(hit.along), Math.min(40, Number(tr.tree_dbh) || 6), si])
  }
  for (const st of raw.citibike) {
    const p: LngLat = [st.lon, st.lat]
    if (!inArea(p)) continue
    const hit = snap(p, allDrivable, 15)
    if (hit) face(hit.seg, hit.side).bikeM += st.capacity * CITIBIKE_M_PER_DOCK + 3
  }
  for (const lot of raw.pluto) {
    if (!lot.latitude || !lot.longitude || !lot.unitsres) continue
    const p: LngLat = [Number(lot.longitude), Number(lot.latitude)]
    if (!inArea(p)) continue
    const street = lot.address?.replace(/^[\d-]+[A-Z]?\s+/, '')
    const hit = snapNamed(p, street, 60, 0)
    if (hit) face(hit.seg, hit.side).units += Number(lot.unitsres)
  }
  for (const lot of raw.pluto) {
    const front = Number(lot.bldgfront) * FT
    const depth = Number(lot.bldgdepth) * FT
    const lotDepth = Number(lot.lotdepth) * FT
    if (!lot.latitude || !lot.longitude || !(front > 2) || !(depth > 2) || lot.numbldgs === '0') continue
    const street = lot.address?.replace(/^[\d-]+[A-Z]?\s+/, '')
    const hit = snapNamed([Number(lot.longitude), Number(lot.latitude)], street, 60, 40)
    if (!hit) continue
    const cls = lot.bldgclass ?? ''
    const kind: BuildingKind = /^[ABC]/.test(cls)
      ? 'row'
      : /^[DR]/.test(cls)
        ? 'apt'
        : /^[SK]/.test(cls)
          ? 'shop'
          : 'other'
    // The lot's centroid sits half a lot back from its front line.
    const frontLine = Math.max(4, hit.dist - (lotDepth || depth) / 2)
    const floors = Math.max(1, Math.round(Number(lot.numfloors) || 2))
    scene.lots.push([
      hit.seg,
      sideCode(hit.side),
      r1(hit.along),
      r1(frontLine),
      r1(Math.min(front, 60)),
      r1(Math.min(depth, 60)),
      floors,
      scene.kinds.indexOf(kind),
    ])
    const [, num = '', name = ''] = /^([\d-]+[A-Z]?)\s+(.*)$/.exec(lot.address ?? '') ?? []
    let si = scene.streets.indexOf(name)
    if (si < 0) si = scene.streets.push(name) - 1
    scene.addresses.push([num, si])
  }

  /** The stretch of curb a sign covers: from its position along its arrow to the neighboring sign. */
  function spanOf(a: Acc, length: number, along: number, arrow: Zone['arrow']): [number, number] {
    const stops = [...new Set(a.positions.map((x) => Math.round(x * 10) / 10))].sort((x, y) => x - y)
    const prev = [...stops].reverse().find((y) => y < along - 1) ?? 0
    const next = stops.find((y) => y > along + 1) ?? length
    return arrow === 'both'
      ? [prev, next]
      : arrow === 'fwd'
        ? [along, next]
        : arrow === 'back'
          ? [prev, along]
          : [along - NO_ARROW_ZONE_M, along + NO_ARROW_ZONE_M]
  }

  /**
   * Time-limited rules, each with the stretches it covers. A rule that covers nearly the whole face (and street
   * cleaning, which always does) gets no spans, meaning the whole curb.
   */
  function timedRules(a: Acc, length: number): Rule[] {
    const byKey = new Map<string, { rule: Rule; spans: [number, number][] }>()
    for (const t of a.timed) {
      const k = JSON.stringify(t.rule)
      const e = byKey.get(k) ?? { rule: t.rule, spans: [] }
      e.spans.push(spanOf(a, length, t.along, t.arrow))
      byKey.set(k, e)
    }
    return [...byKey.values()].map(({ rule, spans }) => {
      const merged = mergeSpans(spans, length)
      const covered = merged.reduce((n, [lo, hi]) => n + hi - lo, 0)
      if (rule.kind === 'cleaning' || covered >= length * WHOLE_FACE_SHARE) return rule
      return { ...rule, spans: merged.map(([lo, hi]) => [Math.round(lo), Math.round(hi)] as [number, number]) }
    })
  }

  /** Total length of the face covered by anytime prohibitions, using each sign's arrow to reach the next sign. */
  function coveredM(a: Acc, length: number): number {
    const spans = a.zones.map((z) => spanOf(a, length, z.along, z.arrow))
    spans.sort((x, y) => x[0] - y[0])
    let total = 0
    let end = -Infinity
    for (const [lo0, hi0] of spans) {
      const lo = Math.max(lo0, end, 0)
      const hi = Math.min(hi0, length)
      if (hi > lo) total += hi - lo
      end = Math.max(end, hi0)
    }
    return total
  }

  // Cross-street names at each end of a segment, for labels like "Union St (5th Ave – 6th Ave)".
  const namesAt = new Map<number, Set<string>>()
  for (const sg of segments) {
    if (sg.oneway === null || !sg.name) continue
    for (const end of [sg.nodes[0], sg.nodes.at(-1)!]) {
      if (!namesAt.has(end)) namesAt.set(end, new Set())
      namesAt.get(end)!.add(sg.name)
    }
  }
  const crossName = (node: number, self: string) => [...(namesAt.get(node) ?? [])].find((x) => x !== self) ?? ''

  // ---- curbs with no signs on file ------------------------------------------
  const lotFaces = new Set(scene.lots.map(([seg, side]) => `${seg}${side === 0 ? 'L' : 'R'}`))
  const midXY = (id: number) => toXY(halfway(segments[id].nodes.map((n) => nodes[n])))
  const dirXY = (id: number) => {
    const pts = segXY[id]
    const [ax, ay] = pts[0]
    const [bx, by] = pts.at(-1)!
    const l = Math.hypot(bx - ax, by - ay) || 1
    return [(bx - ax) / l, (by - ay) / l] as const
  }
  /**
   * The median side of each carriageway of a divided road (4th Ave, Flatbush, Eastern Pkwy): a one-way segment
   * with a same-named one-way twin running the other way alongside it. That curb is a median, never parking.
   */
  const medianSide = new Map<number, Side>()
  const oneways = new Map<string, number[]>()
  for (const sg of segments)
    if (sg.oneway === 1 && sg.name) oneways.set(normName(sg.name), [...(oneways.get(normName(sg.name)) ?? []), sg.id])
  for (const ids of oneways.values())
    for (const a of ids) {
      const [ax, ay] = midXY(a)
      const [dx, dy] = dirXY(a)
      for (const b of ids) {
        if (a === b) continue
        const [ex, ey] = dirXY(b)
        if (dx * ex + dy * ey > -0.7) continue // not running the other way
        const [bx, by] = midXY(b)
        const ahead = (bx - ax) * dx + (by - ay) * dy
        const across = dx * (by - ay) - dy * (bx - ax)
        if (Math.abs(across) < 4 || Math.abs(across) > 45) continue
        if (Math.abs(ahead) > segments[a].lengthM / 2 + 20) continue
        medianSide.set(a, across > 0 ? 'L' : 'R')
        break
      }
    }

  /**
   * True when a sign naming this street stands mid-block on this curb (more than 15 m from either corner, within
   * 20 m of the centerline) but snapped somewhere else or nowhere: the curb has signs, we just put them elsewhere.
   */
  function signsElsewhere(sg: Segment, side: Side): boolean {
    const xs = segXY[sg.id].map((q) => q[0])
    const ys = segXY[sg.id].map((q) => q[1])
    const [x0, x1, y0, y1] = [Math.min(...xs) - 20, Math.max(...xs) + 20, Math.min(...ys) - 20, Math.max(...ys) + 20]
    for (const h of signHits.get(normName(sg.name)) ?? []) {
      if (h.seg === sg.id) continue
      if (h.xy[0] < x0 || h.xy[0] > x1 || h.xy[1] < y0 || h.xy[1] > y1) continue
      const near = snapAll(h.p, [sg.id], 20)[0]
      if (!near || near.along < 15 || near.along > sg.lengthM - 15) continue
      const c = h.compass ? COMPASS[h.compass] : undefined
      if (!c) continue
      const leftDot = -near.dir[1] * c[0] + near.dir[0] * c[1]
      if ((leftDot > 0 ? 'L' : 'R') === side) return true
    }
    return false
  }

  /**
   * A curb with no signs on file can be offered as a last resort only if it looks like an ordinary curb: not a
   * bridge, a median, an arterial or a curb with nothing built along it (a highway trench, a rail yard, a plaza),
   * and OSM doesn't say parking is banned there.
   */
  function exclusion(sg: Segment, side: Side, a: Acc, curbM: number): Exclusion {
    const tags = segTags[sg.id]
    // OSM's left/right follow the way's own direction; reversed one-ways were stored the other way round.
    const osmSide = tags.oneway === '-1' ? (side === 'L' ? 'right' : 'left') : side === 'L' ? 'left' : 'right'
    const lane = tags[`parking:${osmSide}`] ?? tags['parking:both'] ?? tags[`parking:lane:${osmSide}`] ?? tags['parking:lane:both']
    const restriction = tags[`parking:${osmSide}:restriction`] ?? tags['parking:both:restriction']
    const osmParks = !!lane && /^(lane|street_side|half_on_kerb|on_kerb|parallel|diagonal|perpendicular)$/.test(lane)
    if ((tags.bridge && tags.bridge !== 'no') || (tags.tunnel && tags.tunnel !== 'no') || /^(roundabout|circular)$/.test(tags.junction ?? ''))
      return 'structure'
    if ((lane && /^(no|no_parking|no_stopping|no_standing|fire_lane|separate)$/.test(lane)) || /^no_/.test(restriction ?? ''))
      return 'osmNoParking'
    if (medianSide.get(sg.id) === side) return 'median'
    if (/^(trunk|primary|secondary)$/.test(tags.highway) && !osmParks) return 'arterial'
    if (!osmParks && !lotFaces.has(`${sg.id}${side}`) && a.units === 0) return 'noFrontage'
    if (curbM < MIN_USABLE_M) return 'short'
    if (signsElsewhere(sg, side)) return 'snapping'
    return null
  }

  /**
   * The borough a block side is in: where a point a few meters out from the middle of the street, on that side, falls.
   * On a street along the line between two boroughs, each side goes to the one it faces.
   */
  function boroughOf(sg: Segment, side: Side, mid: LngLat): Borough {
    const [dx, dy] = dirXY(sg.id)
    const sgn = side === 'L' ? 1 : -1
    const out: LngLat = [mid[0] + (-dy * 8 * sgn) / KX, mid[1] + (dx * 8 * sgn) / KY]
    for (const p of [out, mid]) {
      const b = boroughs.find((x) => x.area.contains(p))
      if (b) return b.id
    }
    for (const m of [25, 50, 100, 200]) {
      const b = boroughs.find((x) => x.area.nearEdge(out, m))
      if (b) return b.id
    }
    return boroughs[0].id
  }

  const blockFaces: BlockFace[] = []
  for (const sg of segments) {
    if (sg.oneway === null || !sg.name) continue
    // Halfway along the street, not its middle node: a two-node block's "middle node" is an end, which let
    // Gowanus blocks touching 4th Avenue in.
    const mid = halfway(sg.nodes.map((n) => nodes[n]))
    // The margin around the boundary is for the edge streets' own curbs (both sides of Atlantic Avenue, say), not
    // for side streets on the far side of them: a block counts as an edge street only if it runs along the edge.
    const near = (p: LngLat) => covered.nearEdge(p, EDGE_BUFFER_METERS)
    const ends = [nodes[sg.nodes[0]], nodes[sg.nodes.at(-1)!]]
    const inside = covered.contains(mid) || (near(mid) && ends.every(near))
    if (!inside) continue
    for (const side of ['L', 'R'] as const) {
      const a = acc.get(`${sg.id}${side}`) ?? emptyAcc()
      const curbM = Math.max(0, sg.lengthM - CORNER_CLEAR_M)
      const usableM = Math.max(0, curbM - a.hydrants * HYDRANT_CLEAR_M - a.bikeM - coveredM(a, sg.lengthM))
      const rules = timedRules(a, sg.lengthM)
      if (a.signs > 0 && rules.length === 0)
        for (const t of new Set(a.texts)) stats.noRuleTexts.set(t, (stats.noRuleTexts.get(t) ?? 0) + 1)
      // The prohibition that covers the most signs names the reason when too little curb is left.
      const reason = a.zones.length
        ? [...a.zones].sort(
            (x, y) => a.zones.filter((z) => z.kind === y.kind).length - a.zones.filter((z) => z.kind === x.kind).length,
          )[0].kind
        : 'noStanding'
      // Anytime prohibitions over nearly the whole curb (a no-standing avenue, say) name the reason even with no
      // time-based rule.
      const allZoned = a.zones.length > 0 && coveredM(a, sg.lengthM) >= curbM * WHOLE_FACE_SHARE
      const disqualified: DisqualifyReason | null =
        allZoned && rules.length === 0
          ? reason
          : // No time-based rule matched (only a partial no-standing zone, say): regulations are unknown, so never offer it.
            a.signs === 0 || rules.length === 0
            ? 'noData'
            : usableM < MIN_USABLE_M
              ? a.zones.length
                ? reason
                : 'noStanding'
              : null
      let shown = disqualified
      let noRules: NoRulesKind | undefined
      if (disqualified === 'noData') {
        const kind: NoSignKind = a.zones.some((z) => z.kind === 'noData')
          ? 'unparsed'
          : a.signs > 0 || a.zones.length > 0
            ? 'anytimeOnly'
            : 'zero'
        const exclude = kind === 'zero' ? exclusion(sg, side, a, curbM) : kind
        stats.noSign.push({ id: `${sg.id}${side}`, kind, exclude })
        noRules = kind === 'zero' ? 'noSigns' : kind === 'unparsed' ? 'unreadable' : 'noTimedRule'
        // No signs and plainly not a parking curb: say so, rather than draw it as unknown.
        if (exclude && NOT_PARKING.has(exclude)) shown = 'notParking'
      }
      blockFaces.push({
        id: `${sg.id}${side}`,
        segment: sg.id,
        side,
        name: sg.name,
        from: crossName(sg.nodes[0], sg.name),
        to: crossName(sg.nodes.at(-1)!, sg.name),
        curbM: Math.round(curbM),
        usableM: Math.round(usableM),
        hydrants: a.hydrants,
        density: sg.lengthM > 0 ? Math.round((a.units / sg.lengthM) * 100 * 10) / 10 : 0,
        rules,
        disqualified: shown,
        signCount: a.signs,
        borough: boroughOf(sg, side, mid),
        ...(shown === 'noData' && noRules ? { noRules } : {}),
      })
    }
  }

  for (const [k, a] of acc) {
    const seg = segments[Number(k.slice(0, -1))]
    if (!seg) continue
    for (const z of a.zones) {
      const [lo, hi] = spanOf(a, seg.lengthM, z.along, z.arrow)
      let ki = scene.zoneKinds.indexOf(z.kind)
      if (ki < 0) ki = scene.zoneKinds.push(z.kind) - 1
      scene.zones.push([seg.id, sideCode(k.at(-1) as Side), r1(Math.max(0, lo)), r1(Math.min(seg.lengthM, hi)), ki])
    }
  }

  // Drop nodes no segment uses, then renumber.
  const used = new Set(segments.flatMap((sg) => sg.nodes))
  const remap = new Map<number, number>()
  const keptNodes: LngLat[] = []
  nodes.forEach((p, i) => {
    if (used.has(i)) {
      remap.set(i, keptNodes.length)
      keptNodes.push(p)
    }
  })
  for (const sg of segments) sg.nodes = sg.nodes.map((i) => remap.get(i)!)

  const dataset: Dataset = {
    version: 1,
    generatedAt: new Date().toISOString(),
    // The app reads only the box around the covered boroughs (search bounds), so that's all that ships.
    boundary: [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
    ],
    nodes: keptNodes,
    segments,
    blockFaces,
  }
  renumber(dataset, scene, numbering.ids)
  renumberNodes(dataset, previous)
  for (const n of stats.noSign) n.id = `${numbering.ids[parseInt(n.id)]}${n.id.slice(-1)}`
  return { dataset, scene, stats, numbering }
}

/** Union of overlapping [lo, hi] spans, clipped to [0, length]. */
export function mergeSpans(spans: [number, number][], length: number): [number, number][] {
  const out: [number, number][] = []
  for (const [lo0, hi0] of [...spans].sort((x, y) => x[0] - y[0])) {
    const lo = Math.max(0, lo0)
    const hi = Math.min(length, hi0)
    if (hi <= lo) continue
    const last = out.at(-1)
    if (last && lo <= last[1]) last[1] = Math.max(last[1], hi)
    else out.push([lo, hi])
  }
  return out
}

/** The point halfway along a polyline. */
export function halfway(pts: LngLat[]): LngLat {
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
