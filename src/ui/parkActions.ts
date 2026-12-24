import { Calendar } from '../engine/calendar.ts'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import { googleCalendarUrl, remindersToIcs } from '../engine/ics.ts'
import { reminderSchedule, skipReminders, tripReminder, type SkipReminder } from '../engine/reminders.ts'
import { tripSpan } from '../engine/trip.ts'
import { FULL_RUNWAY_HOURS, gradeScore } from '../engine/grade.ts'
import { nextTicketable, nextWindow, sweepOutlook } from '../engine/runway.ts'
import { newRecords, records } from '../engine/record.ts'
import { rulesAt } from '../engine/stretch.ts'
import type { BlockFace } from '../engine/types.ts'
import type { WalkInfo } from '../engine/zones.ts'
import { usePrefs, type Prefs } from '../store/prefs.ts'
import { loadPrebaked, savePrebaked, useParking, type ParkedCar } from '../store/parking.ts'
import { endDrive, secondsSinceFirstSeen, track } from './analytics.ts'
import { curbCompass, ensureArea, loadDataset } from './dataset.ts'
import { blockSpan } from './format.ts'
import { downloadIcs, scheduleInApp } from './notify.ts'
import { clearSpot, pushStatus, setSyncing, syncSpot } from './push.ts'
import { isIOS, isStandalone } from './platform.ts'
import { plan } from './planner.ts'
import { clearOpenDrive } from './useParkGuess.ts'
import { refreshLiveAsp } from './liveAsp.ts'
import { bestMoveKey, bestMoveOf, currentTrip, refreshBestMove } from './moveWindow.ts'

/** "6th Avenue, 3rd Street → 4th Street (west side)": the compass side when the streets are loaded, else left or right. */
export const faceLabel = (f: BlockFace, compass?: string) =>
  [f.name, blockSpan(f)].filter(Boolean).join(', ') + ` (${compass ?? (f.side === 'L' ? 'left' : 'right')} side)`

const calendarFor = (p: Prefs) => new Calendar({ schoolHolidays: true, edits: p.calendarEdits })

export function routeUrl(which: 'A' | 'B') {
  return `${location.origin}${import.meta.env.BASE_URL}?route=${which}`
}

/** Work out the deadline for a car on a face from now; `alongM` limits partial-block rules to the car's position. */
export function deadlineFor(face: BlockFace, from = new Date(), prefs = usePrefs.getState(), alongM?: number) {
  const rules = alongM == null ? face.rules : rulesAt(face.rules, alongM)
  const cal = calendarFor(prefs)
  const t = nextTicketable(rules, from, cal)
  // The end of the sweep that sets the deadline, for "gets swept 9:00–10:30 AM".
  const w = t && t.rule.kind === 'cleaning' ? nextWindow(rules, t.at, cal) : null
  const sweepEnd = w && w.start.getTime() === t!.at.getTime() ? w.end : null
  return { deadline: t?.at ?? null, kind: t?.rule.kind ?? null, sweepEnd }
}

/**
 * Save the parked car and schedule its reminders. Both morning routes are planned in the background afterwards: Save
 * spot doesn't wait for them, and a failed plan leaves the spot as saved (a reminder link plans one then).
 */
export async function parkCar(
  face: BlockFace,
  at: LngLat,
  alongM: number | undefined,
  walk: WalkInfo | undefined,
  photo?: Blob,
  /** The spot's score from the drive, when parking from one. */
  routeScore?: number,
  /** How long the drive took, when parking from one. */
  searchMinutes?: number,
  /** When the car was parked, if earlier than now: a spot saved after the fact. */
  parkedAt?: Date,
) {
  const now = new Date()
  const car: ParkedCar = {
    id: `${now.getTime()}`,
    parkedAt: parkedAt ?? now,
    hasPhoto: false,
    searchMinutes,
    ...(await spotFor(face, at, alongM, walk, now, routeScore)),
  }
  const lastBorough = useParking.getState().car?.borough ?? useParking.getState().history.at(-1)?.borough ?? 'brooklyn'
  await useParking.getState().park(car, photo)
  // Parked in another borough: its 311 suspensions apply now, not the last one's.
  if (car.borough !== lastBorough) void refreshLiveAsp(true)
  // Activation: the first spot saved on this device, and how long it took from the first visit.
  const first = !localStorage.getItem('dodger.activated')
  if (first) localStorage.setItem('dodger.activated', String(Date.now()))
  clearOpenDrive()
  const drive = endDrive()
  track('spot_saved', {
    route_id: drive?.routeId ?? null,
    from_drive: routeScore != null,
    first_time_activation: first,
    time_to_value_seconds: first ? secondsSinceFirstSeen() : null,
    runway_hours: Number.isFinite(car.runwayHours) ? Math.round(car.runwayHours) : null,
    search_minutes: searchMinutes ?? null,
    park_guess: parkedAt != null,
    no_rules: face.disqualified === 'noData',
    no_sweep: !!face.noSweep,
  })
  await afterDeadlineChange(car)
}

/**
 * Everything about a spot that comes from its block: the place, the move time from `now`, and the score. A field the
 * block doesn't have (noRules, noSweep) is there as undefined, so a correction clears the old block's.
 */
async function spotFor(
  face: BlockFace,
  at: LngLat,
  alongM: number | undefined,
  walk: WalkInfo | undefined,
  now: Date,
  routeScore?: number,
) {
  const ds = await loadDataset().catch(() => null)
  const { deadline, kind, sweepEnd } = deadlineFor(face, now, undefined, alongM)
  const runwayHours = deadline ? (deadline.getTime() - now.getTime()) / 3600_000 : Infinity
  return {
    at,
    faceId: face.id,
    alongM,
    place: faceLabel(face, ds?.segments?.[face.segment] ? curbCompass(ds, face) : undefined),
    deadline,
    deadlineKind: kind,
    street: face.name,
    sweepEnd,
    borough: face.borough ?? 'brooklyn',
    walkMinutes: walk?.minutes ?? 0,
    runwayHours,
    noRules: face.disqualified === 'noData' || face.disqualified === 'notParking' ? true : undefined,
    noSweep: face.noSweep ? true : undefined,
    // Outside a drive there's no "best on offer" to compare with, so runway is scored against 5 days.
    score:
      routeScore ??
      gradeScore({
        runwayHours,
        bestRunwayHours: FULL_RUNWAY_HOURS,
        walkMinutes: walk?.effort ?? walk?.minutes ?? 0,
        zones: usePrefs.getState().zones,
        partialCurb: face.rules.some((r) => r.spans),
      }),
  } satisfies Partial<ParkedCar>
}

/**
 * My car is somewhere else (the route review): the spot saved was wrong, so this is the same stay on another block,
 * not a move. The car keeps its id and parked time and nothing goes to history, so Stats don't change. The move time,
 * reminders (on this phone, and on others through sync and the server) and morning routes follow the new block. With
 * no car saved, it's an ordinary Save spot.
 */
export async function correctCar(
  face: BlockFace,
  at: LngLat,
  alongM: number | undefined,
  walk: WalkInfo | undefined,
  photo?: Blob,
) {
  const before = useParking.getState().car
  if (!before) return parkCar(face, at, alongM, walk, photo)
  const fields = await spotFor(face, at, alongM, walk, new Date())
  // Push and calendar confirmations were for the old block's reminders.
  await useParking.getState().correct({ ...fields, pushFor: undefined, calendarFor: undefined }, photo)
  const car = useParking.getState().car
  if (car?.id !== before.id) return
  if (car.borough !== before.borough) void refreshLiveAsp(true)
  track('spot_corrected', {
    runway_hours: Number.isFinite(fields.runwayHours) ? Math.round(fields.runwayHours) : null,
    distance_m: Math.round(haversineMeters(before.at, at)),
    no_rules: face.disqualified === 'noData',
    no_sweep: !!face.noSweep,
  })
  await afterDeadlineChange(car)
}

/**
 * Recompute everything that hangs off the deadline: reminders (push or in-app) and pre-baked routes. Returns once the
 * reminders are on their way; the routes are planned in the background (`prebakeLater`).
 */
export async function afterDeadlineChange(car: ParkedCar) {
  void syncReminders()
  prebakeLater(car)
}

/** The pre-bake running now, so a newer one (a new move time) can tell an older one not to save. */
let prebakeRun = 0

/** Pre-bake in the background: nothing waits on it, and a failure only means a reminder link plans its own route. */
export function prebakeLater(car: ParkedCar): Promise<void> {
  return prebake(car).catch((e) => console.warn('prebake', e))
}

/**
 * Plan both morning routes for the car's move time and keep them for the reminder links (?route=A|B). One at a time
 * and behind any route the app is planning on screen (`background`), so a Find a spot right after Save spot isn't held
 * up. Saved only while the car and its move time are still the ones planned for.
 */
async function prebake(car: ParkedCar) {
  if (!car.deadline) return
  const run = ++prebakeRun
  const prefs = usePrefs.getState()
  const startAt = new Date(Math.max(Date.now(), car.deadline.getTime() - 45 * 60_000))
  // No home yet (the car-first run defers it): the next drive looks near where the car is now.
  const near = prefs.home ? null : car.at
  const A = await plan(prefs, { start: car.at, startAt, mode: 'max', near, background: true })
  if (run !== prebakeRun) return
  const B = await plan(prefs, { start: car.at, startAt, mode: 'quick', near, background: true })
  const now = useParking.getState().car
  if (run !== prebakeRun || now?.id !== car.id || now.deadline?.getTime() !== car.deadline.getTime()) return
  await savePrebaked({ carId: car.id, startAt, A, B })
}

/**
 * Sync brought a change from another phone (main.tsx, onRemoteParking): reschedule this phone's reminders, and plan
 * the morning routes when this phone has none for the car's move time, so tapping a reminder opens a drive.
 */
export async function afterRemoteChange() {
  void syncReminders()
  const car = useParking.getState().car
  if (!car?.deadline) return
  const pre = await loadPrebaked()
  const startAt = Math.max(Date.now(), car.deadline.getTime() - 45 * 60_000)
  if (pre?.carId === car.id && Math.abs(new Date(pre.startAt).getTime() - startAt) < 60 * 60_000) return
  await prebakeLater(car)
}

/**
 * Every reminder for the spot, whichever kinds are chosen: the push server gets these with the choices. The evening
 * one comes at the best time to move when there is one (moveWindow.ts), and a trip adds its own (tripReminder).
 */
function allRemindersFor(car: ParkedCar) {
  if (!car.deadline || car.alertsOff) return []
  const now = new Date()
  const street = car.street ?? car.place
  const spot = { street, kind: car.deadlineKind, sweepEnd: car.sweepEnd }
  const trip = currentTrip(usePrefs.getState(), now)
  const away = trip ? tripReminder(tripSpan(trip, now), car.deadline, street, now) : null
  return [...reminderSchedule(car.deadline, spot, routeUrl('A'), now, bestMoveOf(car, now)), ...(away ? [away] : [])]
}

/**
 * "No sweeping tomorrow": a push for each sweep on the car's curb that's called off before its deadline (Christmas,
 * or a suspension added in Settings). Push only, never in-app timers or the calendar. Needs the curb's rules, so it
 * loads the dataset; offline without it, the spot just goes up without them.
 */
async function skipRemindersFor(car: ParkedCar): Promise<SkipReminder[]> {
  if (!car.deadline || car.alertsOff) return []
  const ds = await loadDataset().catch(() => null)
  const face = ds?.blockFaces.find((f) => f.id === car.faceId)
  if (!face) return []
  const rules = car.alongM == null ? face.rules : rulesAt(face.rules, car.alongM)
  const now = new Date()
  const { skipped } = sweepOutlook(rules, now, calendarFor(usePrefs.getState()))
  return skipReminders(skipped, car.deadline, car.street ?? car.place, now)
}

/** The reminders that will go out for the spot: the kinds chosen in Reminders. */
export function remindersFor(car: ParkedCar) {
  const kinds = usePrefs.getState().alerts
  // The trip reminder has no choice of its own: it goes whenever reminders do. The best time to move goes with the
  // night-before choice.
  return allRemindersFor(car).filter((r) => r.kind === 'trip' || kinds[r.kind === 'best' ? 'nightBefore' : r.kind])
}

/**
 * Identifies a set of reminders, so a push confirmation for an older deadline or older settings doesn't count. The
 * trailing `s2` marks a spot sent with its "no sweeping tomorrow" pushes and whether its deadline is a sweep: spots
 * confirmed before those existed are sent again on the next launch. `b` is the best time to move and `t` the trip,
 * only when there is one, so a spot with neither keeps the key it had before them. Both come from what's saved, not
 * the clock: the key mustn't change when the window or the trip ends, or the reminders already scheduled would stop
 * counting until the next sync.
 */
export function reminderKey(car: ParkedCar) {
  const { alerts: kinds, trip } = usePrefs.getState()
  const best = car.bestMove?.for === bestMoveKey(car) ? car.bestMove.start : undefined
  const extras = `${best ? `|b${best}` : ''}${trip ? `|t${trip.from}~${trip.until}` : ''}`
  return `${car.id}|${car.deadline?.toISOString() ?? ''}|${(['nightBefore', 'soon', 'now'] as const).map((k) => +kinds[k]).join('')}${extras}|s2`
}

/**
 * Hand the current car's reminders to the push server, or cancel them there. While push isn't on, reminders fall
 * back to in-app timers, which only fire while Dodger is open.
 */
export async function syncReminders() {
  const parked = useParking.getState().car
  // The evening reminder moves to the best time to move: work that out first (once per move time).
  if (parked) await refreshBestMove(parked)
  const car = useParking.getState().car
  const reminders = car ? remindersFor(car) : []
  if (pushStatus() !== 'on') {
    scheduleInApp(reminders)
    return
  }
  scheduleInApp([]) // the server sends them; timers would double up while the app is open
  if (!car) return void clearSpot()
  if (!reminders.length) {
    await clearSpot()
    if (useParking.getState().car?.pushFor) useParking.getState().updateCar({ pushFor: undefined })
    return
  }
  const key = reminderKey(car)
  setSyncing(true)
  const ok = await syncSpot(
    {
      carId: car.id,
      faceId: car.faceId,
      label: car.place,
      deadline: car.deadline!,
      sweep: car.deadlineKind === 'cleaning',
      borough: car.borough,
      reminders: [...allRemindersFor(car), ...(await skipRemindersFor(car))],
    },
    usePrefs.getState().alerts,
  )
  setSyncing(false)
  // The car may have changed while the request was out.
  const now = useParking.getState().car
  const pushFor = ok ? key : undefined
  if (now?.id === car.id && now.pushFor !== pushFor) {
    useParking.getState().updateCar({ pushFor })
    if (pushFor)
      track('reminder_created', {
        reminder_type: 'push',
        reminders_count: reminders.length,
        lead_time_minutes: leadMinutes(car, reminders),
      })
  }
}

/** How long before the move deadline the earliest reminder comes. */
function leadMinutes(car: ParkedCar, reminders: { at: Date }[]) {
  if (!car.deadline || !reminders.length) return null
  const earliest = Math.min(...reminders.map((r) => r.at.getTime()))
  return Math.round((car.deadline.getTime() - earliest) / 60_000)
}

/** Re-arm reminders after the alert settings change. */
export const refreshReminders = () => void syncReminders()

const round1 = (n: number) => (isFinite(n) ? Math.round(n * 10) / 10 : null)

/** The car left its spot: cancel its reminders everywhere, file it in history, and log the stay. */
export function leaveSpot(ticket: boolean) {
  const { car, history } = useParking.getState()
  const before = records(history, car)
  useParking.getState().leave(ticket)
  if (car) {
    const now = new Date()
    track('moved_car', {
      ticket,
      stay_hours: round1((now.getTime() - car.parkedAt.getTime()) / 3600_000),
      runway_hours_at_park: round1(car.runwayHours),
      // Negative when the car moved after its move time.
      hours_before_deadline: car.deadline ? round1((car.deadline.getTime() - now.getTime()) / 3600_000) : null,
      deadline_kind: car.deadlineKind,
      from_drive: car.searchMinutes != null,
      score: car.score ?? null,
    })
    for (const r of newRecords(before, records(useParking.getState().history, null)))
      track('record_set', { kind: r.kind, first: r.first })
  } else track('moved_car', { ticket })
  void syncReminders()
}

const calendarDetails = (car: ParkedCar) => `Spot: ${car.place}. Always check the posted sign.`

/**
 * Add the reminders to the phone's calendar. iPhone gets a real URL (api/ics.js): a Home Screen web app can't hand
 * a downloaded file to Calendar, and Safari handles a served .ics better than a blob. Everywhere else, and offline,
 * a file download.
 */
export function exportIcs(car: ParkedCar) {
  const reminders = remindersFor(car)
  // Nothing left to remind about: an empty calendar file (or link, which api/ics.js refuses) helps no one.
  if (!reminders.length) return
  const uid = `dodger-${car.id}`
  if (isIOS && navigator.onLine) {
    const d = {
      u: uid,
      d: calendarDetails(car),
      r: reminders.map((r) => ({ k: r.kind, a: r.at.toISOString(), t: r.title, b: r.body, u: r.url ?? '' })),
    }
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(d))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    const url = `${location.origin}/api/ics?d=${b64}`
    if (isStandalone()) window.open(url, '_blank')
    else location.assign(url)
  } else downloadIcs(remindersToIcs(reminders, uid, new Date(), calendarDetails(car)), 'dodger-move-reminders.ics')
  useParking.getState().updateCar({ calendarFor: car.deadline?.toISOString() })
  track('reminder_created', {
    reminder_type: 'calendar',
    method: isIOS ? 'ics_url' : 'ics',
    reminders_count: reminders.length,
    lead_time_minutes: leadMinutes(car, reminders),
  })
}

/** One Google Calendar event 45 minutes before the move (or the next reminder still ahead). */
export function googleCalendarLink(car: ParkedCar): string | null {
  const r = remindersFor(car)
  const pick = r.find((x) => x.kind === 'soon') ?? r[0]
  return pick ? googleCalendarUrl(pick, calendarDetails(car)) : null
}

export function markGoogleCalendar(car: ParkedCar) {
  useParking.getState().updateCar({ calendarFor: car.deadline?.toISOString() })
  const r = remindersFor(car)
  const pick = r.find((x) => x.kind === 'soon') ?? r[0]
  track('reminder_created', {
    reminder_type: 'calendar',
    method: 'google',
    reminders_count: 1,
    lead_time_minutes: pick ? leadMinutes(car, [pick]) : null,
  })
}

/**
 * The car is still on its block after its move time passed ("It’s still there" on Did you move the car?): work out
 * the next move time from now, so the next sweep gets reminders. Offline without the block's rules, it stays as it
 * was and the parked card keeps showing the passed time.
 */
export async function nextDeadlineAfterPassed(carId: string) {
  const car = useParking.getState().car
  if (car?.id !== carId || !car.deadline || car.deadline.getTime() > Date.now()) return
  const ds = await ensureArea([car.at]).catch(() => null)
  const face = ds?.blockFaces.find((f) => f.id === car.faceId)
  if (!face) return
  const { deadline, kind, sweepEnd } = deadlineFor(face, new Date(), usePrefs.getState(), car.alongM)
  if (useParking.getState().car?.id !== carId) return
  useParking.getState().updateCar({ deadline, deadlineKind: kind, sweepEnd })
  await afterDeadlineChange({ ...car, deadline, deadlineKind: kind, sweepEnd })
}

/** Drop a day marked by the old "It’s suspended" button and work the deadline out again. */
export async function unmarkSuspended(car: ParkedCar, face: BlockFace | undefined, day: string) {
  const prefs = usePrefs.getState()
  const edits = {
    ...prefs.calendarEdits,
    addSuspensions: (prefs.calendarEdits.addSuspensions ?? []).filter((d) => d !== day),
  }
  prefs.set({ calendarEdits: edits })
  if (!face) return
  const { deadline, kind, sweepEnd } = deadlineFor(face, new Date(), { ...prefs, calendarEdits: edits }, car.alongM)
  useParking.getState().updateCar({ deadline, deadlineKind: kind, sweepEnd })
  await afterDeadlineChange({ ...car, deadline, deadlineKind: kind, sweepEnd })
}
