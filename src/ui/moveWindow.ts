import { bestMoveWindow, type BestMove } from '../engine/bestTime.ts'
import { Calendar } from '../engine/calendar.ts'
import { CAR_CURB_M } from '../engine/car.ts'
import { MARK_AREAS, paintedBlocksFor } from '../engine/cells.ts'
import type { LngLat } from '../engine/geo.ts'
import { tripOutlook, tripSpan, tripValid, type Trip, type TripOutlook } from '../engine/trip.ts'
import type { Dataset } from '../engine/types.ts'
import { computeWalkZones, type WalkInfo } from '../engine/zones.ts'
import { useParking, type ParkedCar, type SavedBestMove } from '../store/parking.ts'
import { usePrefs, type Prefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { ensureArea } from './dataset.ts'

/**
 * The best time to move (engine/bestTime.ts) for the parked car, worked out on this phone and kept on the car
 * (`bestMove`, which doesn't sync: each phone works it out from its own copy) for the parked card and the reminders.
 */

// Dev only: `?best=1` (with `?parked=calm`) shows a best time to move tonight 7–9 PM, good for 5 days, whatever the
// blocks say; `?best=0` hides it.
const devBest = import.meta.env.DEV ? new URLSearchParams(location.search).get('best') : null

/** What the best window was worked out for: the move time, home, walk and farther blocks. */
export function bestMoveKey(car: ParkedCar, prefs: Prefs = usePrefs.getState()) {
  return [
    car.deadline?.toISOString() ?? '',
    prefs.home?.join(',') ?? '',
    prefs.zones.green,
    prefs.zones.yellow,
    +prefs.expandRed,
    devBest ?? '',
  ].join('|')
}

/** The car's best window, if it's worked out for the car as it is now and not over. */
export function bestMoveOf(car: ParkedCar, now = new Date()): BestMove | null {
  const b = car.bestMove
  if (!b?.start || !b.end || b.for !== bestMoveKey(car)) return null
  const end = new Date(b.end)
  if (end <= now) return null
  return { start: new Date(b.start), end, goodUntil: b.until ? new Date(b.until) : null, faces: [] }
}

const calendarFor = (p: Prefs) => new Calendar({ schoolHolidays: true, edits: p.calendarEdits })

/** Walk times from home over the streets loaded now. */
export function walkFor(ds: Dataset, home: LngLat, prefs: Prefs): Map<string, WalkInfo> {
  return computeWalkZones(ds, home, prefs.zones, undefined, paintedBlocksFor(ds, MARK_AREAS ? prefs.paintedCells : {}))
}

function devWindow(now: Date): BestMove {
  const start = new Date(Math.max(now.getTime(), new Date(now).setHours(19, 0, 0, 0)))
  return {
    start,
    end: new Date(start.getTime() + 2 * 3600_000),
    goodUntil: new Date(start.getTime() + 5 * 86_400_000),
    faces: [],
  }
}

const running = new Map<string, Promise<boolean>>()

/**
 * Work out the car's best window when it's missing or stale, and keep it on the car. Returns whether it changed (the
 * reminders then need sending again). Without streets (offline) it leaves the car as it was.
 */
export function refreshBestMove(car: ParkedCar): Promise<boolean> {
  const prefs = usePrefs.getState()
  const key = bestMoveKey(car, prefs)
  if (car.bestMove?.for === key) return Promise.resolve(false)
  const id = `${car.id}|${key}`
  const going = running.get(id)
  if (going) return going
  // A failure (streets that don't load, say) leaves the car as it was: the reminders go out at their usual times.
  const p = work(car, prefs, key)
    .catch((e) => {
      console.warn('best time to move', e)
      return false
    })
    .finally(() => running.delete(id))
  running.set(id, p)
  return p
}

async function work(car: ParkedCar, prefs: Prefs, key: string): Promise<boolean> {
  const now = new Date()
  let best: BestMove | null = null
  if (devBest) best = devBest === '1' ? devWindow(now) : null
  else if (car.deadline && prefs.home && car.deadline > now) {
    const ds = await ensureArea([car.at, prefs.home]).catch(() => null)
    if (!ds) return false
    best = bestMoveWindow({
      faces: ds.blockFaces,
      walk: walkFor(ds, prefs.home, prefs),
      cal: calendarFor(prefs),
      now,
      deadline: car.deadline,
      carCurbM: CAR_CURB_M.sedan,
      includeRed: prefs.expandRed,
      excludeFace: car.faceId,
    })
  }
  const saved: SavedBestMove = best
    ? {
        for: key,
        start: best.start.toISOString(),
        end: best.end.toISOString(),
        until: best.goodUntil?.toISOString() ?? null,
      }
    : { for: key }
  const latest = useParking.getState().car
  if (latest?.id !== car.id || bestMoveKey(latest) !== key) return false
  const before = latest.bestMove
  useParking.getState().updateCar({ bestMove: saved })
  if (best && before?.start !== saved.start)
    track('best_move_found', {
      lead_hours: car.deadline ? Math.round((car.deadline.getTime() - best.start.getTime()) / 3600_000) : null,
      good_until_hours: best.goodUntil
        ? Math.round((best.goodUntil.getTime() - best.start.getTime()) / 3600_000)
        : null,
    })
  return before?.start !== saved.start || before?.end !== saved.end || before?.until !== saved.until
}

/** The trip set in You or on the parked card, while it's usable (dates in order, not over). */
export function currentTrip(prefs: Pick<Prefs, 'trip'> = usePrefs.getState(), now = new Date()): Trip | null {
  return tripValid(prefs.trip, now) ? prefs.trip : null
}

/** Which blocks in the walk last the whole trip, from the streets loaded now. */
export function tripOutlookFor(
  ds: Dataset,
  walk: Map<string, WalkInfo>,
  trip: Trip,
  prefs: Prefs,
  now = new Date(),
): TripOutlook & ReturnType<typeof tripSpan> {
  const span = tripSpan(trip, now)
  return {
    ...span,
    ...tripOutlook({
      faces: ds.blockFaces,
      walk,
      cal: calendarFor(prefs),
      parkAt: span.parkAt,
      back: span.back,
      carCurbM: CAR_CURB_M.sedan,
      includeRed: prefs.expandRed,
    }),
  }
}

const SHORT_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const dayDate = (key: string) => new Date(`${key}T12:00:00Z`)

/** "Mon, Jan 2" for a trip day ("YYYY-MM-DD"). */
export const fmtTripDay = (key: string) => SHORT_DAY.format(dayDate(key))
/** "Dec 26 – Jan 2". */
export const fmtTripDates = (t: Trip) => `${MONTH_DAY.format(dayDate(t.from))} – ${MONTH_DAY.format(dayDate(t.until))}`

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' })
const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })
/** "9 PM" for 9:00 PM, "9:30 PM" otherwise. */
const clock = (d: Date) => CLOCK.format(d).replace(':00', '')

/** "Sun 1–3 PM", "Sun 11 AM–1 PM", or "Now until 3 PM" once the window is open. */
export function fmtBestWindow(b: BestMove, now = new Date()): string {
  const end = clock(b.end)
  if (b.start <= now) return `Now until ${end}`
  const start = clock(b.start)
  const range = start.slice(-2) === end.slice(-2) ? `${start.slice(0, -3)}–${end}` : `${start}–${end}`
  return `${WEEKDAY.format(b.start)} ${range}`
}

// Dev only: `?trip=2026-12-26~2027-01-02` sets that trip (`?trip=none` clears it); `?panel=trip` opens the trip screen
// over Home.
const devTrip = import.meta.env.DEV ? new URLSearchParams(location.search).get('trip') : null
if (devTrip) {
  const [from, until] = devTrip.split('~')
  usePrefs.getState().set({ trip: devTrip === 'none' || !until ? null : { from, until } })
}
