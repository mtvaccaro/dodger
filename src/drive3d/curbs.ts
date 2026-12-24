import type { Calendar } from '../engine/calendar.ts'
import { nextTicketable } from '../engine/runway.ts'
import type { BlockFace, DisqualifyReason, Rule, Scene } from '../engine/types.ts'

/**
 * What a stretch of curb means right now.
 * - good: legal for at least GOOD_HOURS
 * - soon: legal now, ticketable within GOOD_HOURS
 * - no: can't park (hydrant, crosswalk, an anytime sign, or a rule in force now)
 * - unknown: no regulation sign matched to this curb
 */
export type CurbState = 'good' | 'soon' | 'no' | 'unknown'

/** `label` is the headline ("Legal", "Hydrant"); `detail` qualifies it ("until Thu 11:30 AM", "15 ft clearance"). */
export type CurbPiece = { lo: number; hi: number; state: CurbState; label: string; detail: string }
type Verdict = { state: CurbState; label: string; detail: string }

const GOOD_HOURS = 12
/** No parking within 15 ft of a hydrant. */
export const HYDRANT_CLEAR_M = 4.572
/** Crosswalk and corner clearance at each end of the block. */
const CORNER_M = 6

const ZONE_LABEL: Record<DisqualifyReason, string> = {
  noStanding: 'No standing',
  noStopping: 'No stopping',
  noParking: 'No parking',
  reserved: 'Reserved',
  commercial: 'Commercial only',
  noData: 'No rules on file',
  notParking: 'Not a place to park',
}

const RULE_LABEL: Record<Rule['kind'], string> = {
  cleaning: 'Street cleaning',
  meter: 'Metered',
  noParking: 'No parking',
  noStanding: 'No standing',
  noStopping: 'No stopping',
  commercial: 'Commercial',
  reserved: 'Reserved',
}

const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'America/New_York' })
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })
const until = (d: Date, now: Date) => {
  const sameDay = d.getTime() - now.getTime() < 20 * 3600_000 && DAY.format(d) === DAY.format(now)
  return `${sameDay ? '' : `${DAY.format(d)} `}${TIME.format(d)}`
}

/** Anytime zones and hydrants indexed by face id. */
export function indexScene(scene: Scene) {
  const zones = new Map<string, { lo: number; hi: number; kind: DisqualifyReason }[]>()
  for (const [seg, side, lo, hi, k] of scene.zones) {
    const id = `${seg}${side ? 'R' : 'L'}`
    zones.set(id, [...(zones.get(id) ?? []), { lo, hi, kind: scene.zoneKinds[k] }])
  }
  const hydrants = new Map<string, number[]>()
  for (const [seg, side, along] of scene.hydrants) {
    const id = `${seg}${side ? 'R' : 'L'}`
    hydrants.set(id, [...(hydrants.get(id) ?? []), along])
  }
  return { zones, hydrants }
}
export type SceneIndex = ReturnType<typeof indexScene>

/** The curb of one block-face, split into stretches by what you could do there right now. */
export function curbPieces(face: BlockFace, lengthM: number, idx: SceneIndex, now: Date, cal: Calendar): CurbPiece[] {
  const zones = idx.zones.get(face.id) ?? []
  const hydrants = idx.hydrants.get(face.id) ?? []
  const cuts = new Set([0, lengthM, CORNER_M, lengthM - CORNER_M])
  for (const z of zones) cuts.add(z.lo).add(z.hi)
  for (const h of hydrants) cuts.add(h - HYDRANT_CLEAR_M).add(h + HYDRANT_CLEAR_M)
  for (const r of face.rules) for (const [a, b] of r.spans ?? []) cuts.add(a).add(b)
  const xs = [...cuts].filter((x) => x >= 0 && x <= lengthM).sort((a, b) => a - b)

  const memo = new Map<string, Verdict>()
  const byRules = (rules: Rule[]) => {
    const k = JSON.stringify(rules)
    let v = memo.get(k)
    if (v) return v
    const t = nextTicketable(rules, now, cal)
    const hours = t ? (t.at.getTime() - now.getTime()) / 3600_000 : Infinity
    v =
      hours <= 0
        ? { state: 'no', label: RULE_LABEL[t!.rule.kind], detail: 'in force now' }
        : hours < GOOD_HOURS
          ? { state: 'soon', label: 'Legal', detail: `until ${until(t!.at, now)}` }
          : { state: 'good', label: 'Legal', detail: t ? `until ${until(t.at, now)}` : face.noSweep ? 'no sweeping here' : 'no limit for 45 days' }
    memo.set(k, v)
    return v
  }

  const out: CurbPiece[] = []
  for (let i = 1; i < xs.length; i++) {
    const lo = xs[i - 1]
    const hi = xs[i]
    if (hi - lo < 0.05) continue
    const m = (lo + hi) / 2
    let v: Verdict
    const zone = zones.find((z) => z.lo <= m && m <= z.hi)
    if (m < CORNER_M || m > lengthM - CORNER_M) v = { state: 'no', label: 'Crosswalk', detail: 'corner clearance' }
    else if (hydrants.some((h) => Math.abs(h - m) <= HYDRANT_CLEAR_M))
      v = { state: 'no', label: 'Hydrant', detail: '15 ft clearance' }
    else if (zone) v = { state: 'no', label: ZONE_LABEL[zone.kind], detail: 'anytime' }
    else if (face.disqualified === 'noData') v = { state: 'unknown', label: 'No rules on file', detail: 'check the sign' }
    else if (face.disqualified === 'notParking') v = { state: 'no', label: 'Not a place to park', detail: 'no signs on file' }
    else if (face.disqualified) v = { state: 'no', label: 'Too short', detail: 'less than a car length' }
    else v = byRules(face.rules.filter((r) => !r.spans || r.spans.some(([a, b]) => a <= m && m <= b)))
    const last = out.at(-1)
    if (
      last &&
      last.state === v.state &&
      last.label === v.label &&
      last.detail === v.detail &&
      Math.abs(last.hi - lo) < 0.01
    )
      last.hi = hi
    else out.push({ lo, hi, ...v })
  }
  return out
}

export const pieceAt = (pieces: CurbPiece[], m: number) => pieces.find((p) => p.lo <= m && m <= p.hi) ?? null
