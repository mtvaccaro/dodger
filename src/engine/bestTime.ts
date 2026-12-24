import type { Calendar } from './calendar.ts'
import { nextTicketable, nextWindow } from './runway.ts'
import { nyParts } from './time.ts'
import type { BlockFace, Rule } from './types.ts'
import type { WalkInfo } from './zones.ts'

/**
 * The best time to move, not the deadline (DODGER-259). "Move by Mon 11:30" sends everyone hunting at the same hour.
 * Right after a block's sweep ends, that side is empty and stays legal for days; by the deadline those spaces are
 * gone. So: within the hours before the car's move time, find when blocks within the walk of home finish their
 * sweep and stay legal well past the deadline, and suggest moving then, as long as it beats what opens up at the
 * deadline itself. Rules only: Dodger has no live occupancy, so "freshly swept" stands in for "spaces open".
 */

/** How far before the move time to look for a better window. */
export const LOOKBACK_HOURS = 48
/** How long a freshly swept block counts as open: the window shown is this long, from the first sweep that ends. */
export const WINDOW_HOURS = 2
/** A window needs at least this many freshly swept blocks, so one block isn't the whole story. */
export const MIN_OPENINGS = 2
/** What the window offers must last at least this long past the car's move time. */
export const MIN_PAST_DEADLINE_HOURS = 48
/** …and beat what opens up at the move time itself by this much. */
export const MIN_GAIN_HOURS = 24
/** A window has to start at least this long before the move time, or it's just the deadline rush. */
export const MIN_LEAD_HOURS = 2
/** Windows start between these New York hours: nobody moves the car at 3 AM for this. */
export const EARLIEST_START_MIN = 7 * 60
export const LATEST_START_MIN = 21 * 60
/** …and end by this time the same evening. */
export const LATEST_END_MIN = 22 * 60

export type BestMove = {
  /** When to move: from now, if the window is already open. */
  start: Date
  end: Date
  /** How long the blocks that open then stay legal (the MIN_OPENINGS-th best); null = past the 45-day horizon. */
  goodUntil: Date | null
  /** The freshly swept blocks behind the window, best first. */
  faces: string[]
}

export type BestMoveInput = {
  faces: BlockFace[]
  walk: Map<string, WalkInfo>
  cal: Calendar
  now: Date
  /** The car's move time. */
  deadline: Date
  carCurbM: number
  /** Search the red ring too (Settings' farther blocks). */
  includeRed: boolean
  /** The car's own block side, which can't be where it moves to. */
  excludeFace?: string
}

/** A block side the car could move to: in the walk, a place to park with room for the car, with rules on file. */
export function movableFaces(
  faces: BlockFace[],
  walk: Map<string, WalkInfo>,
  carCurbM: number,
  includeRed: boolean,
  exclude?: string,
): BlockFace[] {
  return faces.filter((f) => {
    if (f.disqualified || f.usableM < carCurbM || f.id === exclude) return false
    const w = walk.get(f.id)
    if (!w || w.paint === 'never' || w.zone === 'out') return false
    return w.zone !== 'red' || includeRed || w.paint === 'always'
  })
}

/** A rule that covers only part of the block leaves room elsewhere on it: judge the block by its whole-block rules. */
export const wholeBlockRules = (rules: Rule[]) => rules.filter((r) => !r.spans)

type Opening = { face: string; at: Date; until: number }

const untilTime = (rules: Rule[], at: Date, cal: Calendar) => nextTicketable(rules, at, cal)?.at.getTime() ?? Infinity

/** The `n`th best (latest) good-until among openings, or -Infinity with fewer than `n`. */
function nthBest(openings: Opening[], n: number): number {
  if (openings.length < n) return -Infinity
  return openings.map((o) => o.until).sort((a, b) => b - a)[n - 1]
}

/** Sweeps ending in (from, to] on each block, with how long the block stays legal from then. */
function openingsBetween(faces: BlockFace[], from: Date, to: Date, cal: Calendar): Opening[] {
  const out: Opening[] = []
  for (const f of faces) {
    const rules = wholeBlockRules(f.rules)
    const sweeps = rules.filter((r) => r.kind === 'cleaning' && !r.anytime)
    if (!sweeps.length) continue
    let cursor = from
    for (let i = 0; i < 20; i++) {
      const w = nextWindow(sweeps, cursor, cal)
      if (!w || w.end > to) break
      out.push({ face: f.id, at: w.end, until: untilTime(rules, w.end, cal) })
      cursor = w.end
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime())
}

const H = 3600_000

/**
 * The best window to move the car before its move time, or null when moving at the move time is as good. See the
 * constants above for each threshold.
 */
export function bestMoveWindow(input: BestMoveInput): BestMove | null {
  const { cal, now, deadline } = input
  const faces = movableFaces(input.faces, input.walk, input.carCurbM, input.includeRed, input.excludeFace)
  const d = deadline.getTime()
  // A window that opened up to WINDOW_HOURS ago may still be open now.
  const from = new Date(Math.max(now.getTime() - WINDOW_HOURS * H, d - LOOKBACK_HOURS * H))
  if (from.getTime() >= d) return null
  const openings = openingsBetween(faces, from, deadline, cal)
  const within = (a: number, b: number) => openings.filter((o) => o.at.getTime() >= a && o.at.getTime() <= b)
  // What opens up in the rush before the move time, when everyone on the car's side is looking.
  const baseline = nthBest(within(d - WINDOW_HOURS * H, d), MIN_OPENINGS)

  let best: { start: Date; end: Date; value: number; faces: Opening[] } | null = null
  const seen = new Set<number>()
  for (const o of openings) {
    const s = o.at.getTime()
    if (seen.has(s) || s > d - MIN_LEAD_HOURS * H) continue
    seen.add(s)
    const p = nyParts(o.at)
    if (p.minutes < EARLIEST_START_MIN || p.minutes > LATEST_START_MIN) continue
    const fresh = within(s, s + WINDOW_HOURS * H)
    const value = nthBest(fresh, MIN_OPENINGS)
    if (value < d + MIN_PAST_DEADLINE_HOURS * H || value < baseline + MIN_GAIN_HOURS * H) continue
    const eveningEnd = s + (LATEST_END_MIN - p.minutes) * 60_000
    const end = Math.min(s + WINDOW_HOURS * H, eveningEnd, d)
    const start = Math.max(s, now.getTime())
    if (end - start < 15 * 60_000) continue
    // The longest stay wins; on a tie, the later window, which gives up less of the spot the car is in.
    if (!best || value > best.value || (value === best.value && s > best.start.getTime()))
      best = { start: new Date(start), end: new Date(end), value, faces: fresh }
  }
  if (!best) return null
  const order = [...best.faces].sort((a, b) => b.until - a.until)
  return {
    start: best.start,
    end: best.end,
    goodUntil: Number.isFinite(best.value) ? new Date(best.value) : null,
    faces: [...new Set(order.map((o) => o.face))],
  }
}
