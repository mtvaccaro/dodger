import { Calendar } from '../engine/calendar.ts'
import type { LngLat } from '../engine/geo.ts'
import { remindersToIcs } from '../engine/ics.ts'
import { reminderSchedule } from '../engine/reminders.ts'
import { FULL_RUNWAY_HOURS, gradeScore } from '../engine/grade.ts'
import { nextTicketable } from '../engine/runway.ts'
import { rulesAt } from '../engine/stretch.ts'
import type { BlockFace } from '../engine/types.ts'
import type { WalkInfo } from '../engine/zones.ts'
import { usePrefs, type Prefs } from '../store/prefs.ts'
import { savePrebaked, useParking, type ParkedCar } from '../store/parking.ts'
import { downloadIcs, scheduleInApp } from './notify.ts'
import { plan } from './planner.ts'

export const faceLabel = (f: BlockFace) => `${f.name}, ${f.from} → ${f.to} (${f.side === 'L' ? 'left' : 'right'} curb)`

const calendarFor = (p: Prefs) => new Calendar({ schoolHolidays: p.schoolHolidays, edits: p.calendarEdits })

export function routeUrl(which: 'A' | 'B') {
  return `${location.origin}${import.meta.env.BASE_URL}?route=${which}`
}

/** Work out the deadline for a car on a face from now; `alongM` limits partial-block rules to the car's position. */
export function deadlineFor(face: BlockFace, from = new Date(), prefs = usePrefs.getState(), alongM?: number) {
  const rules = alongM == null ? face.rules : rulesAt(face.rules, alongM)
  const t = nextTicketable(rules, from, calendarFor(prefs))
  return { deadline: t?.at ?? null, kind: t?.rule.kind ?? null }
}

/** Save the parked car, then pre-bake both morning routes and schedule reminders. */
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
) {
  const now = new Date()
  const { deadline, kind } = deadlineFor(face, now, undefined, alongM)
  const runwayHours = deadline ? (deadline.getTime() - now.getTime()) / 3600_000 : Infinity
  const car: ParkedCar = {
    id: `${now.getTime()}`,
    at,
    faceId: face.id,
    alongM,
    place: faceLabel(face),
    parkedAt: now,
    deadline,
    deadlineKind: kind,
    walkMinutes: walk?.minutes ?? 0,
    runwayHours,
    hasPhoto: false,
    searchMinutes,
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
  }
  await useParking.getState().park(car, photo)
  await afterDeadlineChange(car)
}

/** Recompute everything that hangs off the deadline: pre-baked routes and in-app reminders. */
export async function afterDeadlineChange(car: ParkedCar) {
  scheduleInApp(remindersFor(car))
  if (!car.deadline) return
  const prefs = usePrefs.getState()
  const startAt = new Date(Math.max(Date.now(), car.deadline.getTime() - 45 * 60_000))
  const [A, B] = await Promise.all([
    plan(prefs, { start: car.at, startAt, mode: 'max' }),
    plan(prefs, { start: car.at, startAt, mode: 'quick' }),
  ])
  await savePrebaked({ carId: car.id, startAt, A, B })
}

export function remindersFor(car: ParkedCar) {
  if (!car.deadline || car.alertsOff) return []
  const kinds = usePrefs.getState().alerts
  return reminderSchedule(car.deadline, car.place, routeUrl('A')).filter((r) => kinds[r.kind])
}

/** Re-arm in-app reminders after the alert settings change. */
export function refreshReminders() {
  const car = useParking.getState().car
  scheduleInApp(car ? remindersFor(car) : [])
}

export function exportIcs(car: ParkedCar) {
  downloadIcs(remindersToIcs(remindersFor(car), `dodger-${car.id}`), 'dodger-move-reminders.ics')
  useParking.getState().updateCar({ calendarFor: car.deadline?.toISOString() })
}

/**
 * The deadline's street cleaning was called off (snow, emergency): record the suspension and move the deadline
 * to the next rule after it.
 */
export async function markSuspended(car: ParkedCar, face: BlockFace) {
  if (!car.deadline) return
  const prefs = usePrefs.getState()
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(car.deadline)
  const edits = {
    ...prefs.calendarEdits,
    addSuspensions: [...new Set([...(prefs.calendarEdits.addSuspensions ?? []), day])],
  }
  prefs.set({ calendarEdits: edits })
  const { deadline, kind } = deadlineFor(face, new Date(), { ...prefs, calendarEdits: edits }, car.alongM)
  useParking.getState().updateCar({ deadline, deadlineKind: kind })
  await afterDeadlineChange({ ...car, deadline, deadlineKind: kind })
}
