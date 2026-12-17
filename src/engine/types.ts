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
  | { status: 'unparsed' }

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

/** Why a block-face is never offered. noData = no time-based regulation sign was matched to it. */
export type DisqualifyReason = 'noStanding' | 'noStopping' | 'noParking' | 'reserved' | 'commercial' | 'noData'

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
}

export type Dataset = {
  version: 1
  generatedAt: string
  boundary: LngLat[]
  nodes: LngLat[]
  segments: Segment[]
  blockFaces: BlockFace[]
}
