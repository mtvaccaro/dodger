import { del, keys } from 'idb-keyval'
import { prefsToWire, reconcile, toWire, type Local } from './merge.ts'
import { useParking, type ParkedCar } from './parking.ts'
import { usePrefs, type Prefs } from './prefs.ts'
import { ApiError, api, useSession } from './session.ts'

/**
 * Accounts sync. The zustand stores stay the source of truth on the device; this keeps the server copy in step.
 * Every change, and every open, focus and reconnect, runs one sync: pull the server copy, combine it with the device
 * (`reconcile` in merge.ts), apply the result here, then upload what the server is missing. A failed upload changes
 * nothing local; the next sync tries again. Signed out, none of it runs.
 */

type Meta = { prefsUpdatedAt: string | null; carDirty: boolean }
const META = 'dodger.sync'
const DEBOUNCE_MS = 2000

function loadMeta(): Meta {
  try {
    const m = JSON.parse(localStorage.getItem(META) ?? 'null')
    if (m) return { prefsUpdatedAt: m.prefsUpdatedAt ?? null, carDirty: !!m.carDirty }
  } catch {
    // fall through
  }
  return { prefsUpdatedAt: null, carDirty: false }
}
const saveMeta = (m: Meta) => localStorage.setItem(META, JSON.stringify(m))

let applying = false
let running: Promise<boolean> | null = null
let again = false
let timer: ReturnType<typeof setTimeout> | undefined
let started = false
const remote = new Set<() => void>()
/**
 * Run `f` after sync takes a change from another phone that affects reminders: a car parked or moved, a new move
 * time, reminders off for the spot, other reminder kinds. The app reschedules this phone's reminders there (main.tsx);
 * the store stays free of UI code.
 */
export function onRemoteParking(f: () => void) {
  remote.add(f)
  return () => void remote.delete(f)
}

const signedIn = () => useSession.getState().status === 'signed-in'
/** Signed in, or signed in until the session ended: changes are stamped for the server either way. */
const hasSession = () => useSession.getState().status !== 'signed-out'
const hydrated = () =>
  new Promise<void>((resolve) =>
    useParking.persist.hasHydrated() ? resolve() : useParking.persist.onFinishHydration(() => resolve()),
  )

/**
 * Run one sync now, or right after the one in flight. Resolves true when the server has everything this device has,
 * false when it couldn't be reached or refused; never throws.
 */
export function syncNow(): Promise<boolean> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    let ok = false
    do {
      again = false
      try {
        await syncOnce()
        ok = true
      } catch (e) {
        ok = false
        if (!(e instanceof ApiError)) console.warn('sync', e)
      }
    } while (again && signedIn())
    return ok && signedIn()
  })().finally(() => (running = null))
  return running
}

/** Going to the background with a change still waiting: send it now, before the phone is locked or the app closed. */
function flush() {
  if (timer === undefined || !signedIn()) return
  clearTimeout(timer)
  timer = undefined
  void syncNow()
}

/** Sync after changes settle. */
export function syncSoon() {
  if (!signedIn()) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    timer = undefined
    void syncNow()
  }, DEBOUNCE_MS)
}

async function syncOnce() {
  if (!signedIn()) return
  await hydrated()
  const server = await api.pull()
  const meta = loadMeta()
  const { car, history } = useParking.getState()
  const local: Local = { prefs: usePrefs.getState(), car, history, ...meta }
  const plan = reconcile(local, server)

  applying = true
  try {
    if (plan.prefs) usePrefs.getState().set(plan.prefs)
    if (plan.parkingChanged) useParking.setState({ car: plan.car, history: plan.history })
  } finally {
    applying = false
  }
  if (remindersChanged(car, plan.car, plan.parkingChanged, local.prefs, plan.prefs)) remote.forEach((f) => f())
  meta.prefsUpdatedAt = plan.prefsUpdatedAt
  if (!plan.uploadCar) meta.carDirty = false
  saveMeta(meta)

  if (plan.uploadPrefs) {
    const at = meta.prefsUpdatedAt ?? new Date().toISOString()
    const r = await api.putPrefs(prefsToWire(usePrefs.getState()), at)
    saveMeta({ ...loadMeta(), prefsUpdatedAt: r.saved ? at : r.prefs.updatedAt })
    if (!r.saved) again = true
  }
  for (const m of plan.uploadMoves) await api.leave(m.id, m.leftAt.toISOString(), m.ticket, toWire(m))
  if (plan.uploadCar) {
    try {
      await api.putCar(toWire(plan.uploadCar))
      if (useParking.getState().car?.id === plan.uploadCar.id) saveMeta({ ...loadMeta(), carDirty: false })
    } catch (e) {
      // 409: the server has a newer car, or this one was moved on another device. The next pull settles it.
      if (e instanceof ApiError && e.status === 409) {
        saveMeta({ ...loadMeta(), carDirty: false })
        again = true
      } else throw e
    }
  }
}

/** Start syncing: watch the stores and pull on open, focus and reconnect. Safe to call more than once. */
export function startSync() {
  if (started) return
  started = true
  // Expired sessions stamp their changes too, so they reach the server once the same person signs in again.
  usePrefs.subscribe((p, prev) => {
    if (applying || !hasSession() || samePrefs(p, prev)) return
    saveMeta({ ...loadMeta(), prefsUpdatedAt: new Date().toISOString() })
    syncSoon()
  })
  useParking.subscribe((s, prev) => {
    if (applying || !hasSession() || (s.car === prev.car && s.history === prev.history)) return
    if (s.car && s.car !== prev.car) saveMeta({ ...loadMeta(), carDirty: true })
    // Parked or moved: other phones' reminders hang on it, so it goes now. Edits to the same car can wait.
    if (s.car?.id !== prev.car?.id) {
      clearTimeout(timer)
      timer = undefined
      void syncNow()
    } else syncSoon()
  })
  useSession.subscribe((s, prev) => {
    if (s.status === 'signed-in' && prev.status !== 'signed-in') void syncNow()
  })
  window.addEventListener('online', () => signedIn() && void syncNow())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') flush()
    else if (signedIn()) void syncNow()
  })
  window.addEventListener('pagehide', flush)
  if (signedIn()) void syncNow()
}

/**
 * Whether what sync took from another phone changes this phone's reminders: another car (or none), the same car with
 * a new move time, on another block (corrected with My car is somewhere else) or its reminders turned off or on,
 * different reminder kinds, or a trip (its reminder). A home or walk that moves the best time to move is picked up
 * by the parked card, which works the window out again and resends.
 */
function remindersChanged(
  before: ParkedCar | null,
  after: ParkedCar | null,
  parkingChanged: boolean,
  prefs: Prefs,
  taken: Partial<Prefs> | null,
) {
  if (taken) {
    const differs = (k: 'alerts' | 'trip') =>
      k in taken && JSON.stringify(taken[k] ?? null) !== JSON.stringify(prefs[k] ?? null)
    if (differs('alerts') || differs('trip')) return true
  }
  if (!parkingChanged) return false
  if (!before || !after || before.id !== after.id) return before !== after
  return (
    (before.deadline?.getTime() ?? null) !== (after.deadline?.getTime() ?? null) ||
    before.faceId !== after.faceId ||
    !!before.alertsOff !== !!after.alertsOff ||
    before.deadlineKind !== after.deadlineKind
  )
}

const samePrefs = (a: Prefs, b: Prefs) => JSON.stringify(prefsToWire(a)) === JSON.stringify(prefsToWire(b))

/**
 * Wipe the account's data from this device: prefs, the car, history, photos and the sync record. For sign-out and
 * account delete, which return the app to a signed-out first run.
 */
export async function clearAccountData() {
  applying = true
  try {
    usePrefs.getState().reset()
    useParking.setState({ car: null, history: [] })
  } finally {
    applying = false
  }
  localStorage.removeItem(META)
  const all = await keys()
  await Promise.all(
    all.filter((k) => typeof k === 'string' && (k.startsWith('photo:') || k === 'dodger.prebaked')).map((k) => del(k)),
  )
}
