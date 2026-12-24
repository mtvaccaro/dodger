import { aimSide, type Curb, type DriveStep } from './steps.ts'
import { nyParts } from './time.ts'

/**
 * Spoken guidance for a drive (DODGER-258): which short line to say now, if any. Pure, so the browser's speech, a
 * native app's (CarPlay, Android Auto) or a test can all use it. The caller says a line only when nothing is being
 * said, then calls `markSaid`; a line whose moment passed while another was spoken is dropped, never queued.
 */

export type VoiceKind = 'turn' | 'reroute' | 'camera' | 'end' | 'block'

export type VoiceLine = { kind: VoiceKind; key: string; text: string }

export type VoiceInput = {
  /** Changes with each new route (rerouted, extended), so the same corner on a new route can be said again. */
  routeId: number
  steps: readonly DriveStep[]
  /** The step on screen. */
  at: number
  /** Meters along the drive, from GPS; null until you're on the route. */
  progressM: number | null
  offRoute: boolean
  rerouting: boolean
  /** Driven to the end of the route without parking. */
  ended: boolean
  /** The drive card's camera line, keyed by camera so each is said once per drive. */
  camera: { key: string; text: string } | null
  /** Sides with no sweeping in the area (`noSweep`). */
  noSweep?: (faceId: string) => boolean
  now: Date
}

export type VoiceMemory = {
  keys: Set<string>
  /** When each text was last said, so a reroute doesn't repeat what was just heard. */
  texts: Map<string, number>
}

export const newVoiceMemory = (): VoiceMemory => ({ keys: new Set(), texts: new Map() })

/** A turn is said this far before the corner (about 9 s at 30 mph), and not inside the last few meters. */
export const TURN_AHEAD_M = 120
const TURN_LATE_M = 8
/** The block to check is said this far before it starts. */
export const BLOCK_AHEAD_M = 150
const BLOCK_LATE_M = 10
/** The same words aren't said twice within this, whatever the key. */
const REPEAT_MS = 90_000

/** The line to say now, most important first: the next turn, then a reroute, a camera, the end, the block ahead. */
export function nextLine(v: VoiceInput, mem: VoiceMemory): VoiceLine | null {
  const t = v.now.getTime()
  const fresh = (l: VoiceLine | null): l is VoiceLine => {
    if (!l || mem.keys.has(l.key)) return false
    const last = mem.texts.get(l.text)
    return last == null || t - last > REPEAT_MS
  }
  // Off the route, the old route's turns and blocks are wrong: only the reroute is worth saying.
  if (v.offRoute) {
    const l: VoiceLine | null = v.rerouting
      ? { kind: 'reroute', key: `reroute|${v.routeId}`, text: 'Off the route. Finding a new way.' }
      : null
    return fresh(l) ? l : null
  }
  if (v.ended) {
    const l: VoiceLine = { kind: 'end', key: `end|${v.routeId}`, text: 'End of the route. Keep looking, or end the drive.' }
    return fresh(l) ? l : null
  }
  for (const l of [turnLine(v), cameraLine(v), blockLine(v)]) if (fresh(l)) return l
  return null
}

export function markSaid(mem: VoiceMemory, line: VoiceLine, now: Date) {
  mem.keys.add(line.key)
  mem.texts.set(line.text, now.getTime())
}

function turnLine(v: VoiceInput): VoiceLine | null {
  const p = v.progressM
  if (p == null) return null
  // Every street change on the route ahead, across steps: the turn onto the next block's street sits at the end of
  // this step, and should be said before the step changes.
  for (const s of v.steps.slice(Math.max(0, v.at))) {
    for (let i = 0; i < s.via.length; i++) {
      const m = s.viaM?.[i]
      const turn = s.turns?.[i]
      if (m == null || m <= p + TURN_LATE_M) continue
      if (m - p > TURN_AHEAD_M) return null
      if (turn !== 'left' && turn !== 'right' && turn !== 'uturn') continue
      const street = spokenStreet(s.via[i])
      if (!street) continue
      const text = turn === 'uturn' ? `Make a U-turn onto ${street}.` : `Turn ${turn} onto ${street}.`
      return { kind: 'turn', key: `turn|${v.routeId}|${Math.round(m)}`, text }
    }
  }
  return null
}

function cameraLine(v: VoiceInput): VoiceLine | null {
  return v.camera ? { kind: 'camera', key: `camera|${v.camera.key}`, text: v.camera.text } : null
}

function blockLine(v: VoiceInput): VoiceLine | null {
  const s = v.steps[v.at]
  const p = v.progressM
  if (!s || p == null) return null
  const d = s.blockM - p
  if (d > BLOCK_AHEAD_M || d < BLOCK_LATE_M) return null
  const text = blockText(s.curbs, v.now, v.noSweep)
  if (!text) return null
  // Keyed by the sides, so a reroute past the same block doesn't say it again.
  return { kind: 'block', key: `block|${s.stops.map((x) => x.faceId).join(',')}`, text }
}

const LEGAL = new Set(['best', 'look', 'worse'])

/** "Next block on your right is good until Thursday at 8 AM." Null when neither side is worth a look. */
export function blockText(
  curbs: readonly Curb[],
  now: Date,
  noSweep?: (faceId: string) => boolean,
): string | null {
  const aim = aimSide(curbs, now)
  const worth = curbs.filter((c) => c.state === 'best' || c.state === 'look')
  if (!worth.length) return null
  const pick = (aim ? curbs.find((c) => c.side === aim) : null) ?? worth[0]
  if (!LEGAL.has(pick.state) || !('score' in pick)) return null
  const both = !aim && worth.length === 2
  const until = pick.until
  const where = both ? 'Next block' : `Next block on your ${pick.side}`
  const sides = both ? ' on both sides' : ''
  if (pick.faceId && noSweep?.(pick.faceId) && !until) return `${where} has no sweeping${sides}.`
  if (until === undefined) return `${where} is good${sides}.`
  if (until === null) return `${where} has no sweep for 45 days${sides}.`
  return `${where} is good${sides} ${spokenUntil(until, now)}.`
}

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** "until 8 AM", "until 8 AM tomorrow", "until Thursday at 11:30 AM", "until December 30", in New York time. */
export function spokenUntil(d: Date, now: Date): string {
  const a = nyParts(d)
  const n = nyParts(now)
  const h = Math.floor(a.minutes / 60)
  const m = a.minutes % 60
  const clock = `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
  const days = Math.round((Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(n.year, n.month - 1, n.day)) / 86400_000)
  if (days <= 0) return `until ${clock}`
  if (days === 1) return `until ${clock} tomorrow`
  if (days < 7) return `until ${WEEKDAY[a.weekday]} at ${clock}`
  return `until ${MONTH[a.month - 1]} ${a.day}`
}

/** A street name as it should be heard: no "(surface)" or other notes in brackets. */
export function spokenStreet(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, '').trim()
}
