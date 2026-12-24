import { useEffect, useSyncExternalStore } from 'react'
import {
  carMovedAsk,
  drivingAway,
  pruneDismissals,
  type MovedCar,
  type MovedDismissal,
  type MovedReason,
} from '../engine/carMoved.ts'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import type { Fix, OpenDrive } from '../engine/parkGuess.ts'
import { useParking, type ParkedCar } from '../store/parking.ts'
import { track } from './analytics.ts'
import { nextDeadlineAfterPassed } from './parkActions.ts'
import { geoPermission } from './location.ts'
import { loadOpenDrive } from './useParkGuess.ts'

/**
 * "Did you move the car?" when the app opens, or comes back after a while, and something says the car left its spot
 * while Dodger was closed (engine/carMoved.ts). It asks on the parked card; Yes goes on to Moved the car, No keeps
 * the spot and stays quiet about that sign.
 */

const SEEN_KEY = 'dodger.lastSeen'
const DISMISS_KEY = 'dodger.movedAsk'
/** Away at least this long before a return to the front counts as a new visit. */
const RESUME_MS = 5 * 60_000
/** How long to watch GPS for driving speed on a visit. */
const SAMPLE_MS = 10_000
/** Fixes vaguer than this say nothing about where the phone is. */
const MAX_ACCURACY_M = 100

function readNumber(key: string): number | null {
  try {
    const v = Number(localStorage.getItem(key))
    return v > 0 ? v : null
  } catch {
    return null
  }
}

const markSeen = () => {
  try {
    localStorage.setItem(SEEN_KEY, String(Date.now()))
  } catch {
    // Private mode: without it, a move time that passed while closed just isn't noticed.
  }
}

// Read before anything this launch changes them: when the app was last on screen, and a drive left open (Home clears
// a stale one as it opens).
const launchedAt = Date.now()
const atLaunch: { seen: number | null; drive: OpenDrive | null } =
  typeof localStorage === 'undefined'
    ? { seen: null, drive: null }
    : { seen: readNumber(SEEN_KEY), drive: loadOpenDrive() }

/** When the app went to the background, for a return to the front. */
let hiddenAt = 0
if (typeof document !== 'undefined') {
  markSeen()
  setInterval(() => document.visibilityState === 'visible' && markSeen(), 60_000)
  document.addEventListener('visibilitychange', () => {
    markSeen()
    if (document.hidden) hiddenAt = Date.now()
  })
  window.addEventListener('pagehide', markSeen)
}

function loadDismissed(): MovedDismissal[] {
  try {
    const v = localStorage.getItem(DISMISS_KEY)
    return v ? (JSON.parse(v) as MovedDismissal[]) : []
  } catch {
    return []
  }
}

function saveDismissed(d: MovedDismissal[]) {
  try {
    localStorage.setItem(DISMISS_KEY, JSON.stringify(d))
  } catch {
    // It may ask again next time; that's all.
  }
}

/** A few seconds of GPS, only when location is already allowed: never opens the system prompt. */
function sample(): Promise<Fix[]> {
  if (geoPermission() !== 'granted' || !('geolocation' in navigator)) return Promise.resolve([])
  return new Promise((done) => {
    const fixes: Fix[] = []
    let id = 0
    const finish = () => {
      navigator.geolocation.clearWatch(id)
      clearTimeout(timer)
      done(fixes)
    }
    const timer = setTimeout(finish, SAMPLE_MS)
    id = navigator.geolocation.watchPosition(
      (pos) => {
        if (pos.coords.accuracy > MAX_ACCURACY_M) return
        fixes.push({ at: [pos.coords.longitude, pos.coords.latitude], t: pos.timestamp, speed: pos.coords.speed })
        // Two good fixes give a speed; the phone's own speed needs only one.
        if (fixes.length >= 2 || (pos.coords.speed ?? 0) > 0) finish()
      },
      finish,
      { enableHighAccuracy: true, maximumAge: 5000, timeout: SAMPLE_MS },
    )
  })
}

type Ask = { carId: string; reason: MovedReason; deadline: number | null }
let ask: Ask | null = null
const listeners = new Set<() => void>()
const setAsk = (a: Ask | null) => {
  ask = a
  listeners.forEach((l) => l())
}

// Dev only: ?moved=drive|late|driving shows the ask for that reason over a saved spot (try with ?parked=calm).
const devReason = import.meta.env.DEV ? new URLSearchParams(location.search).get('moved') : null
const devMoved: MovedReason | null =
  devReason === 'drive' || devReason === 'late' || devReason === 'driving' ? devReason : null

const asMoved = (car: ParkedCar): MovedCar => ({
  id: car.id,
  at: car.at,
  parkedAt: new Date(car.parkedAt).getTime(),
  deadline: car.deadline ? new Date(car.deadline).getTime() : null,
})

/** Cars already checked on this launch: the launch signs count once, whichever screen shows the card first. */
const checked = new Set<string>()

async function check(car: ParkedCar, visit: { seen: number | null; drive: OpenDrive | null }, since: number) {
  const moved = asMoved(car)
  // Saved during this visit: nothing can have happened to it while the app was closed.
  if (moved.parkedAt >= since && !devMoved) return
  const now = Date.now()
  let reason: MovedReason | null = devMoved
  let distance: number | null = null
  if (!reason) {
    const quick = carMovedAsk({
      car: moved,
      now,
      lastSeen: visit.seen,
      openDrive: visit.drive,
      driving: false,
      dismissed: loadDismissed(),
    })
    reason = quick
    // GPS only when nothing else has already said so.
    if (!reason) {
      const fixes = await sample()
      const last = fixes[fixes.length - 1]
      if (last) distance = Math.round(haversineMeters(moved.at, last.at as LngLat))
      reason = carMovedAsk({
        car: moved,
        now,
        lastSeen: visit.seen,
        openDrive: visit.drive,
        driving: drivingAway(moved.at, fixes),
        dismissed: loadDismissed(),
      })
    }
  }
  if (!reason || ask) return
  setAsk({ carId: car.id, reason, deadline: moved.deadline })
  track('car_moved_ask_shown', {
    reason,
    hours_since_seen: visit.seen ? Math.round(((now - visit.seen) / 3600_000) * 10) / 10 : null,
    distance_m: distance,
  })
}

/**
 * The ask for this car, if Dodger has a reason to think it moved. Checks once when the card first shows on a launch,
 * and again when the app comes back after RESUME_MS away.
 */
export function useCarMovedAsk(car: ParkedCar): MovedReason | null {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => ask,
  )
  const carId = car.id
  useEffect(() => {
    // A new spot: an unanswered ask about the last one no longer applies, and mustn't hold this one's back.
    if (ask && ask.carId !== carId) setAsk(null)
    const parked = () => {
      const c = useParking.getState().car
      return c?.id === carId ? c : null
    }
    if (!checked.has(carId)) {
      checked.add(carId)
      const c = parked()
      if (c) void check(c, atLaunch, launchedAt)
    }
    const onVisible = () => {
      if (document.hidden || !hiddenAt || Date.now() - hiddenAt < RESUME_MS) return
      const away = hiddenAt
      hiddenAt = 0
      const c = parked()
      // Back after a while: the move time may have passed meanwhile. An open drive is Home's to ask about here.
      if (c) void check(c, { seen: away, drive: null }, Date.now())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [carId])
  return current?.carId === carId ? current.reason : null
}

/** The driver answered: moved (go on to Moved the car) or still there (keep the spot, and don't ask that again). */
export function answerCarMoved(moved: boolean) {
  const a = ask
  if (!a) return
  setAsk(null)
  track('car_moved_ask_answered', { reason: a.reason, answer: moved ? 'moved' : 'still_there' })
  if (moved) return
  saveDismissed([
    ...pruneDismissals(loadDismissed(), a.carId),
    { carId: a.carId, reason: a.reason, at: Date.now(), deadline: a.deadline },
  ])
  // Still there past its move time: the next sweep sets a new one, with its own reminders.
  void nextDeadlineAfterPassed(a.carId)
}
