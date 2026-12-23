import type { LngLat } from './geo.ts'

/** 0 = Sunday … 6 = Saturday, matching Date#getDay. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

/**
 * What a curb rule means for a private car that wants to stay parked.
 * - cleaning: alternate side street cleaning; suspended on every ASP suspension day.
 * - meter: metered parking; long-term parking is ticketable during the window. Suspended on major holidays.
 * - noParking / noStanding / noStopping: plain prohibitions.
 * - commercial: commercial vehicles or truck loading only.
 * - reserved: authorized vehicles, carshare, ambulance, EV charging, fire zone, driveway, farmers market.
 */
export type RuleKind = 'cleaning' | 'meter' | 'noParking' | 'noStanding' | 'noStopping' | 'commercial' | 'reserved'

export type Rule = {
  kind: RuleKind
  /** True when the rule applies at all times; days/start/end are then ignored. */
  anytime: boolean
  days: Weekday[]
  /** Minutes after local midnight. end may be <= start for windows that cross midnight. */
  start: number
  end: number
  /** Active only on NYC public school days. */
  schoolDays?: boolean
  /**
   * Stretches of the block-face the rule covers, in meters from the segment's first node. Absent means the whole
   * curb (street cleaning always is).
   */
  spans?: [number, number][]
  /** Inclusive month range, 1–12, e.g. [5, 10] for May–October. */
  months?: [number, number]
}

export type ParsedSign =
  | { status: 'rules'; rules: Rule[] }
  | { status: 'ignored' } // informational sign with no curb rule
  | { status: 'unparsed'; noText?: true } // noText: DOT has the sign but not its words ("Description Not Available")

export type Side = 'L' | 'R'

/** A street segment between two intersections, in the order its geometry runs. */
export type Segment = {
  id: number
  name: string
  /** Node indexes along the geometry; first and last are intersections. */
  nodes: number[]
  lengthM: number
  /** 1 = drivable only from first to last node, -1 = only last to first, 0 = both ways, null = not drivable. */
  oneway: 1 | -1 | 0 | null
}

/**
 * Why a block-face is never offered. noData = no time-based regulation sign was matched to it. notParking = no signs
 * at all, and it isn't a curb anyone parks on: a median, an arterial, a bridge, a curb with nothing built along it.
 */
export type DisqualifyReason =
  | 'noStanding'
  | 'noStopping'
  | 'noParking'
  | 'reserved'
  | 'commercial'
  | 'noData'
  | 'notParking'

/** The boroughs whose streets Dodger covers, with the ids the server uses (api/_lib/boroughs.js). */
export type Borough = 'manhattan' | 'bronx' | 'brooklyn' | 'queens' | 'staten-island'

/**
 * Why a noData block side has no rule on file. noSigns: DOT has no signs for that curb at all, which in most of east
 * Queens, the northeast Bronx and southeast Brooklyn likely means no street cleaning, though that's unconfirmed.
 * unreadable: a sign the parser can't read. noTimedRule: signs, but none with a time-based rule (only a partial
 * no-standing zone, say). In every case the app knows no sweeping rule for that side and must not guess one.
 */
export type NoRulesKind = 'noSigns' | 'unreadable' | 'noTimedRule'

export type BlockFace = {
  /** `${segmentId}${side}` */
  id: string
  segment: number
  side: Side
  name: string
  from: string
  to: string
  curbM: number
  /** Curb length after hydrant and Citi Bike deductions. */
  usableM: number
  hydrants: number
  /** Residential units per 100 m of block-face. Lower is better. */
  density: number
  rules: Rule[]
  disqualified: DisqualifyReason | null
  signCount: number
  /**
   * Set on the device (markNoSweepAreas), not in the data: no rules on file, in an area with almost no sweeping, so
   * treated as a street with no alternate side parking. `disqualified` is then null.
   */
  noSweep?: boolean
  /** Absent in data built before boroughs: Brooklyn. */
  borough?: Borough
  /** Only on noData sides: why there's no rule on file. */
  noRules?: NoRulesKind
}

export type Dataset = {
  version: 1
  generatedAt: string
  boundary: LngLat[]
  nodes: LngLat[]
  segments: Segment[]
  blockFaces: BlockFace[]
}

/** What a building is, for drawing it: row house, apartment block, shop with flats above, or anything else. */
export type BuildingKind = 'row' | 'apt' | 'shop' | 'other'

/**
 * Street furniture and buildings for the 3D drive view, kept out of the main dataset so the app doesn't load it.
 * Positions are along a segment (meters from its first node) on one side, like signs.
 */
export type Scene = {
  version: 1
  /** [segment, side (0 = L, 1 = R), along m, front-of-lot offset from centerline m, frontage m, depth m, floors, kind] */
  lots: [number, 0 | 1, number, number, number, number, number, number][]
  kinds: BuildingKind[]
  /** Address of each building in `lots`, same order: [house number, index into `streets`]. From PLUTO. */
  addresses: [string, number][]
  /** Street names as PLUTO writes them ("BERKELEY PLACE"). */
  streets: string[]
  /** Street trees: [segment, side, along m, trunk diameter in inches, species index] */
  trees: [number, 0 | 1, number, number, number][]
  /** Species common names from the 2015 tree census ("London planetree"), indexed by `trees`. */
  treeSpecies: string[]
  /** [segment, side, along m] */
  hydrants: [number, 0 | 1, number][]
  /** Stretches under an anytime prohibition: [segment, side, from m, to m, reason index into zoneKinds] */
  zones: [number, 0 | 1, number, number, number][]
  zoneKinds: DisqualifyReason[]
}
