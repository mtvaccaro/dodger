import type { LiveSuspension } from '../engine/calendar.ts'
import type { Borough } from '../engine/types.ts'
import { nyDay } from '../engine/time.ts'
import { useParking } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { loadDataset } from './dataset.ts'
import { afterDeadlineChange, deadlineFor } from './parkActions.ts'

/**
 * Snow and emergency suspensions, from 311 through Dodger's server (api/asp). The driver never marks a day: the app
 * reads what the city announced, layers it over the bundled calendar (`calendarEdits.live`), and works the parked
 * car's move time out again. Offline or on an error, the last answer stays.
 *
 * 311 can suspend some boroughs only, so the app asks for the borough the car is parked in: the borough of its block,
 * saved with the spot (`car.borough`). With no car, the last car's borough; with none ever, or for a spot saved before
 * boroughs, Brooklyn.
 */

export type { Borough }
/** The borough whose suspensions apply to this phone. */
export function aspBorough(): Borough {
  const { car, history } = useParking.getState()
  if (car) return car.borough ?? 'brooklyn'
  return history.at(-1)?.borough ?? 'brooklyn'
}

const EVERY_MS = 10 * 60_000
let last = 0

// Dev only: ?asp=today|tomorrow fakes a snow suspension that day, since the dev server has no /api.
const devAsp =
  import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('asp') : null

const DATE = /^\d{4}-\d{2}-\d{2}$/
function clean(v: unknown): LiveSuspension[] | null {
  if (!Array.isArray(v)) return null
  return v
    .filter((d) => d && typeof d.date === 'string' && DATE.test(d.date) && typeof d.reason === 'string')
    .slice(0, 7)
    .map((d) => ({ date: d.date, reason: d.reason.slice(0, 40) }))
}

async function fetchLive(): Promise<LiveSuspension[] | null> {
  if (devAsp === 'today' || devAsp === 'tomorrow')
    return [{ date: nyDay(new Date(), devAsp === 'today' ? 0 : 1).key, reason: 'snow' }]
  try {
    const res = await fetch(`/api/asp?borough=${aspBorough()}`)
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
    return clean((await res.json()).suspended)
  } catch {
    return null
  }
}

/**
 * Fetch the live status (at most every 10 minutes unless `force`) and apply it. Returns true when the parked car's
 * move time changed, which already re-sent its reminders.
 */
export async function refreshLiveAsp(force = false): Promise<boolean> {
  if (!force && Date.now() - last < EVERY_MS) return false
  last = Date.now()
  const live = await fetchLive()
  return live ? applyLiveAsp(live) : false
}

export async function applyLiveAsp(live: LiveSuspension[]): Promise<boolean> {
  const prefs = usePrefs.getState()
  if (JSON.stringify(prefs.calendarEdits.live ?? []) === JSON.stringify(live)) return false
  prefs.set({ calendarEdits: { ...prefs.calendarEdits, live } })
  const car = useParking.getState().car
  if (!car?.deadline) return false
  const ds = await loadDataset().catch(() => null)
  const face = ds?.blockFaces.find((f) => f.id === car.faceId)
  if (!face) return false
  const { deadline, kind, sweepEnd } = deadlineFor(face, new Date(), usePrefs.getState(), car.alongM)
  if (deadline?.getTime() === car.deadline.getTime()) return false
  const now = useParking.getState().car
  if (now?.id !== car.id) return false
  useParking.getState().updateCar({ deadline, deadlineKind: kind, sweepEnd })
  await afterDeadlineChange({ ...car, deadline, deadlineKind: kind, sweepEnd })
  return true
}
