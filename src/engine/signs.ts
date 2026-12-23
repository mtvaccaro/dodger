import type { ParsedSign, Rule, RuleKind, Weekday } from './types.ts'

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const
const MONTHS = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
]
const ALL_DAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6]
const ABBR: Record<string, string> = {
  MON: 'MONDAY',
  TUE: 'TUESDAY',
  TUES: 'TUESDAY',
  WED: 'WEDNESDAY',
  THU: 'THURSDAY',
  THUR: 'THURSDAY',
  THURS: 'THURSDAY',
  FRI: 'FRIDAY',
  SAT: 'SATURDAY',
  SUN: 'SUNDAY',
}
const EXCEPT_SUNDAY: Weekday[] = [1, 2, 3, 4, 5, 6]
const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5]

/** Informational signs that carry no curb rule of their own. */
const IGNORE = [
  /PAY-BY-CELL/,
  /\bPANEL\b/,
  /METERS ARE NOT IN EFFECT/,
  /\(INFORMATION/,
  /INFORMATION SIGN/,
  /REAL TIME PUBLIC INFORMATION/,
  /CURBSIDE EV CHARGING SIGN/,
  /^SIGN NOT REQUIRED/,
  /^(ATTENTION DRIVERS \d+ MINUTE IDLING|NO ENGINE IDLING)/, // the idling law, not a curb rule
  /LIMITED PARKING IS NOT IN EFFECT/, // a note under another sign
  /^BIKE \(SYMBOL\)/,
  /SHARED E-SCOOTER/, // where scooters park, not cars
  /CODING RIDER/, // the consulate codes under a diplomat sign, which carries the rule
  /^NO TRUCKS\b/, // trucks only
  /^TRUCK OR TRAILER PARKING PROHIBITED/,
  /^((BACK|HEAD) IN (ANGLE|\d+ DEG)|PARALLEL PARKING ONLY)(?!.*\d\s?(AM|PM))/, // how to park, not when
]

function classify(text: string): RuleKind | 'busStop' | null {
  if (/SANITATION BROOM/.test(text)) return 'cleaning'
  if (/BUS STOP|BUS LAYOVER/.test(text)) return 'busStop'
  if (/COMMERCIAL|LOADING ONLY|TRUCK LOADING/.test(text)) return 'commercial'
  if (
    /\bAVO\b|AMBULANCE|AMBULETTE|DOCTOR LICENSE PLATES|CARSHARE PARKING ONLY|ELECTRIC VEHICLE CHARGING ONLY|LICENSE PLATES ONLY|\bNYP\b|FIRE ZONE|HIDDEN DRIVEWAY|FARMERS MARKET|AUTHORIZED VEHICLE|\bFHV\b|FOR-HIRE VEHICLES|TAXI/.test(
      text,
    )
  )
    return 'reserved'
  if (/\bHMP\b|HOUR METERED|METERED PARKING/.test(text)) return 'meter'
  if (/NO STOPPING/.test(text)) return 'noStopping'
  if (/NO STANDING/.test(text)) return 'noStanding'
  if (/NO PARKING/.test(text)) return 'noParking'
  return null
}

function parseClock(t: string): number | null {
  if (t === 'NOON') return 12 * 60
  if (t === 'MIDNIGHT') return 0
  const m = /^(\d{1,2})(?::(\d{2}))?(AM|PM)$/.exec(t)
  if (!m) return null
  let h = Number(m[1]) % 12
  if (m[3] === 'PM') h += 12
  return h * 60 + Number(m[2] ?? 0)
}

/**
 * "8:30-10PM" leaves AM or PM off the start. Street cleaning is always a short window, so it takes the end's
 * ("9:30-11AM" is 9:30AM). Anything else takes the reading that lasts longer: a rule read too short would call the
 * curb legal when it isn't.
 */
function bareStart(bare: string, end: number | null, kind: RuleKind): number | null {
  const am = parseClock(`${bare}AM`)
  const pm = parseClock(`${bare}PM`)
  if (am == null || pm == null || end == null) return null
  const length = (start: number) => (end - start + 1440) % 1440 || 1440
  if (kind === 'cleaning') return length(am) <= length(pm) ? am : pm
  return length(am) >= length(pm) ? am : pm
}

const CLOCK = String.raw`(?:\d{1,2}(?::\d{2})?\s?(?:AM|PM)|NOON|MIDNIGHT)`
const TOKEN = new RegExp(
  [
    String.raw`(?<range>${CLOCK})\s*-\s*(?<rangeEnd>${CLOCK})`,
    String.raw`(?<bareRange>(?<bare>\d{1,2}(?::\d{2})?))\s*-\s*(?<bareEnd>${CLOCK})`,
    String.raw`(?<dayRange>(?:${DAY_NAMES.join('|')}))\s*-\s*(?<dayRangeEnd>(?:${DAY_NAMES.join('|')}))`,
    String.raw`(?<monthRange>(?:${MONTHS.join('|')}))\s*-\s*(?<monthRangeEnd>(?:${MONTHS.join('|')}))`,
    String.raw`(?<except>EXCEPT\s+(?:${DAY_NAMES.join('|')})(?:\s*(?:&|AND|,)?\s*(?:${DAY_NAMES.join('|')}))*)`,
    String.raw`(?<allDays>ALL DAYS|7 DAYS)`,
    String.raw`(?<school>SCHOOL DAYS)`,
    String.raw`(?<anytime>ANYTIME|AT ALL TIMES)`,
    String.raw`(?<day>${DAY_NAMES.join('|')})`,
  ].join('|'),
  'g',
)

function dayRange(a: string, b: string): Weekday[] {
  const i = DAY_NAMES.indexOf(a as (typeof DAY_NAMES)[number])
  const j = DAY_NAMES.indexOf(b as (typeof DAY_NAMES)[number])
  const out: Weekday[] = []
  for (let d = i; ; d = (d + 1) % 7) {
    out.push(d as Weekday)
    if (d === j) return out
  }
}

/** Remove parenthetical notes and arrows that would confuse tokenizing. */
function clean(description: string): string {
  return (
    description
      .toUpperCase()
      .replace(/\(SUPERSEDES[^)]*\)/g, ' ')
      .replace(/\(USE[^)]*\)/g, ' ')
      .replace(/<->|-->|<--|->|<-/g, ' ')
      // A stray space inside a time ("10A M-11:30AM", in a few dozen Manhattan broom signs).
      .replace(/\b(\d{1,2}(?::\d{2})?)([AP]) M\b/g, '$1$2M')
      // Abbreviated day names ("TUES & FRI").
      .replace(/\b(MON|TUES?|WED|THU|THURS?|FRI|SAT|SUN)\b\.?/g, (d) => ABBR[d.replace('.', '')])
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/**
 * Signs that allow parking but not for a car that stays put, read as no parking whenever staying would be ticketed:
 * - "2 HOUR PARKING 8:30AM-7PM EXCEPT SUNDAY": a time limit, so no parking (for a long stay) during its window.
 * - "PARKING PERMITTED MONDAY 7AM-7PM ONLY": no parking at every other time. Each permitted day gets no parking from
 *   the window's end to its start the next morning; every other day gets no parking from the window's start round
 *   the clock to the next day's start. Together they cover everything outside the permitted windows.
 */
function timeLimitOrPermitted(text: string): ParsedSign | null {
  const limit = /^\d+ HOURS? PARKING\b/.test(text)
  const permitted = /^PARKING PERMITTED\b.*\bONLY\b/.test(text)
  if (!limit && !permitted) return null
  const rules = parseWindows(text, 'noParking')
  if (!rules || rules.length === 0) return { status: 'unparsed' }
  if (limit) return { status: 'rules', rules }
  if (rules.length !== 1) return { status: 'unparsed' }
  const [{ days, start, end }] = rules
  if (end <= start) return { status: 'unparsed' }
  const others = ALL_DAYS.filter((d) => !days.includes(d))
  const out: Rule[] = [{ kind: 'noParking', anytime: false, days, start: end, end: start }]
  if (others.length) out.push({ kind: 'noParking', anytime: false, days: others, start, end: start })
  return { status: 'rules', rules: out }
}

/**
 * Parse an NYC DOT sign description into curb rules.
 * Each time range takes the days listed before it; "EXCEPT <day>", "ALL DAYS" and "SCHOOL DAYS"
 * apply to every range on the sign that has no days of its own.
 */
export function parseSign(description: string | undefined): ParsedSign {
  if (!description) return { status: 'unparsed' }
  const text = clean(description)
  // DOT has a sign here but not its words: whatever it says governs its stretch, so it reads as no data there.
  if (text === 'DESCRIPTION NOT AVAILABLE') return { status: 'unparsed', noText: true }
  if (IGNORE.some((re) => re.test(text))) return { status: 'ignored' }

  const limited = timeLimitOrPermitted(text)
  if (limited) return limited

  const cls = classify(text)
  if (!cls) return { status: 'unparsed' }
  const kind: RuleKind = cls === 'busStop' ? 'noStanding' : cls

  const noHours = !new RegExp(CLOCK).test(text)
  if (
    cls === 'busStop' ||
    /ANYTIME|AT ALL TIMES/.test(text) ||
    ((cls === 'reserved' || cls === 'commercial') && noHours)
  ) {
    return { status: 'rules', rules: [{ kind, anytime: true, days: ALL_DAYS, start: 0, end: 0 }] }
  }

  const rules = parseWindows(text, kind)
  if (!rules) return { status: 'unparsed' }
  if (rules.length === 0) {
    // A prohibition with no times on it ("NO STANDING TEMPORARY CONSTRUCTION REGULATION") applies at all times.
    if (kind === 'noStanding' || kind === 'noStopping' || kind === 'noParking')
      return { status: 'rules', rules: [{ kind, anytime: true, days: ALL_DAYS, start: 0, end: 0 }] }
    return { status: 'unparsed' }
  }
  return { status: 'rules', rules }
}

/** The time windows on a sign, each with its days. null = a time we can't read; [] = no times at all. */
function parseWindows(text: string, kind: RuleKind): Rule[] | null {
  const rules: Rule[] = []
  let pendingDays: Weekday[] = []
  let defaultDays: Weekday[] | null = null
  let school = false
  let months: [number, number] | undefined
  const undated: Rule[] = []

  for (const m of text.matchAll(TOKEN)) {
    const g = m.groups!
    if (g.range || g.bareRange) {
      const end = parseClock((g.rangeEnd ?? g.bareEnd).replace(/\s/g, ''))
      const start = g.range ? parseClock(g.range.replace(/\s/g, '')) : bareStart(g.bare, end, kind)
      if (start == null || end == null) return null
      const rule: Rule = { kind, anytime: false, days: pendingDays, start, end }
      if (pendingDays.length === 0) undated.push(rule)
      rules.push(rule)
      pendingDays = []
    } else if (g.dayRange) {
      pendingDays = [...pendingDays, ...dayRange(g.dayRange, g.dayRangeEnd)]
    } else if (g.monthRange) {
      months = [MONTHS.indexOf(g.monthRange) + 1, MONTHS.indexOf(g.monthRangeEnd) + 1]
    } else if (g.except) {
      const excluded = DAY_NAMES.map((d, i) => (g.except.includes(d) ? i : -1)).filter((i) => i >= 0)
      defaultDays = ALL_DAYS.filter((d) => !excluded.includes(d))
    } else if (g.allDays) {
      defaultDays = ALL_DAYS
    } else if (g.school) {
      school = true
      defaultDays = WEEKDAYS
    } else if (g.day) {
      pendingDays = [...pendingDays, DAY_NAMES.indexOf(g.day as (typeof DAY_NAMES)[number]) as Weekday]
    }
  }

  // Days written after the last time range ("8AM-6PM MONDAY") belong to the ranges without days.
  if (pendingDays.length) for (const r of undated) r.days = pendingDays
  for (const r of undated)
    if (r.days.length === 0) r.days = defaultDays ?? (kind === 'cleaning' ? EXCEPT_SUNDAY : ALL_DAYS)
  for (const r of rules) {
    r.days = [...new Set(r.days)].sort() as Weekday[]
    if (school) r.schoolDays = true
    if (months) r.months = months
  }
  return rules
}

export { EXCEPT_SUNDAY, ALL_DAYS, WEEKDAYS }
