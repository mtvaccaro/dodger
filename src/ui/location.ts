import { useSyncExternalStore } from 'react'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import { track } from './analytics.ts'
import { PARK_FIX, preciseEnough } from './fixQuality.ts'

/**
 * Location permission, asked for in the product first and only then from the system.
 *
 * Nothing here calls the system location prompt until someone taps a button that needs their position and has
 * read why. GPS watches (auto-park, the drive's blue dot) only run once permission is already granted, so they
 * never open the system prompt on their own.
 */

export type GeoPermission = 'granted' | 'prompt' | 'denied' | 'unsupported'
/** Why the app wants your position right now; picks the words on the ask. */
export type LocateReason = 'park' | 'route' | 'start' | 'follow'

const KEY = 'dodger.geo'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

function remembered(): GeoPermission {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'granted' || v === 'denied' ? v : 'prompt'
  } catch {
    return 'prompt'
  }
}

/**
 * Dev and the drive simulator only: ?geo=granted counts location as allowed whatever the browser says, for the
 * /gps.html pin or sim.html to drive.
 */
const devGranted = (import.meta.env.DEV || __SIM__) && new URLSearchParams(location.search).get('geo') === 'granted'

let state: GeoPermission =
  typeof navigator !== 'undefined' && 'geolocation' in navigator
    ? devGranted
      ? 'granted'
      : remembered()
    : 'unsupported'

function set(next: GeoPermission) {
  if (next === state) return
  state = next
  try {
    if (next === 'granted' || next === 'denied') localStorage.setItem(KEY, next)
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode: the Permissions API below still keeps this current.
  }
  emit()
}

// The browser's own answer wins over what we remembered, and follows changes made in Settings.
if (state !== 'unsupported' && !devGranted && navigator.permissions?.query) {
  navigator.permissions
    .query({ name: 'geolocation' })
    .then((s) => {
      set(s.state as GeoPermission)
      s.onchange = () => set(s.state as GeoPermission)
    })
    .catch(() => {})
}

export const geoPermission = () => state

export function useGeoPermission(): GeoPermission {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

function onFixAllowed() {
  if (state !== 'granted') track('location_permission_granted', { permission_context: lastReason })
  set('granted')
}
function onFixError(err: GeolocationPositionError) {
  if (err.code !== err.PERMISSION_DENIED) return
  if (state !== 'denied') track('location_permission_denied', { permission_context: lastReason })
  set('denied')
}

/** One position fix. Opens the system prompt if permission hasn't been decided, so only call it after the ask. */
function fix(reason: LocateReason, timeoutMs = 8000): Promise<LngLat | null> {
  if (state === 'unsupported') return Promise.resolve(null)
  if (reason === 'park') return parkFix()
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        onFixAllowed()
        resolve([p.coords.longitude, p.coords.latitude])
      },
      (err) => {
        onFixError(err)
        resolve(null)
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30_000 },
    ),
  )
}

/**
 * Where the car is, for Save spot: waits for a reading made just now and good to `PARK_FIX.maxAccuracyM`, and gives
 * null (tap the block instead) when none comes in time. An old or rough fix would pick the wrong block (DODGER-218).
 */
function parkFix(): Promise<LngLat | null> {
  return new Promise((resolve) => {
    let done = false
    let watch: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    // The wait starts once location is allowed: time spent reading the system prompt doesn't count.
    const arm = () => {
      if (!timer && !done) timer = setTimeout(() => finish(null), PARK_FIX.timeoutMs)
    }
    const onGranted = () => state === 'granted' && arm()
    const finish = (at: LngLat | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      listeners.delete(onGranted)
      if (watch !== undefined) navigator.geolocation.clearWatch(watch)
      resolve(at)
    }
    listeners.add(onGranted)
    onGranted()
    watch = navigator.geolocation.watchPosition(
      (p) => {
        onFixAllowed()
        arm()
        if (preciseEnough(p.coords.accuracy)) finish([p.coords.longitude, p.coords.latitude])
      },
      (err) => {
        onFixError(err)
        // Denied ends it now; a slow or failed reading keeps the watch going until the timeout.
        if (err.code === err.PERMISSION_DENIED) finish(null)
        else arm()
      },
      { enableHighAccuracy: true, maximumAge: PARK_FIX.maxAgeMs },
    )
    if (done) navigator.geolocation.clearWatch(watch)
  })
}

type Pending = { reason: LocateReason; denied: boolean; resolve: (allow: boolean) => void }
let pending: Pending | null = null
const pendingListeners = new Set<() => void>()

export function useLocationAsk(): Pending | null {
  return useSyncExternalStore(
    (l) => {
      pendingListeners.add(l)
      return () => pendingListeners.delete(l)
    },
    () => pending,
  )
}

/** The ask's buttons call this: true to go on to the system prompt, false to use the fallback. */
export function answerLocationAsk(allow: boolean) {
  const p = pending
  pending = null
  pendingListeners.forEach((l) => l())
  p?.resolve(allow)
}

/** What the last ask was for, so the system's answer can say which action it came from. */
let lastReason: LocateReason | null = null

/** Said no already: explain how to turn it back on, once per session; after that, go straight to the fallback. */
let deniedShown = false

/**
 * Your position for something you just tapped, or null to use that action's fallback (pick on the map, start from
 * the car or home). Asks in the product first when the system prompt would otherwise appear cold.
 */
export async function locate(reason: LocateReason): Promise<LngLat | null> {
  if (state === 'unsupported') return null
  if (state === 'granted') return fix(reason)
  const denied = state === 'denied'
  if (denied && deniedShown) return null
  if (denied) deniedShown = true
  lastReason = reason
  track('location_permission_prompted', { permission_context: reason, previously_denied: denied })
  const allow = await new Promise<boolean>((resolve) => {
    pending = { reason, denied, resolve }
    pendingListeners.forEach((l) => l())
  })
  if (!allow) track('location_ask_skipped', { permission_context: reason, previously_denied: denied })
  if (!allow) return null
  // After a no, the browser won't ask again, but a fix still works if they've just switched it on in Settings.
  return fix(reason)
}

// Dev only: ?ask=park|route|start|follow opens that sheet on load, and &geo=denied shows the blocked version, so each
// can be reviewed without changing the browser's real permission.
if (import.meta.env.DEV && typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search)
  const reason = q.get('ask')
  if (reason === 'park' || reason === 'route' || reason === 'start' || reason === 'follow')
    pending = { reason, denied: q.get('geo') === 'denied', resolve: () => {} }
}

/** Where the phone is, from one quick fix, only when location is already allowed (never asks); else null. */
export function quietFix(): Promise<LngLat | null> {
  if (state !== 'granted') return Promise.resolve(null)
  return new Promise((done) =>
    navigator.geolocation.getCurrentPosition(
      (pos) => done([pos.coords.longitude, pos.coords.latitude]),
      () => done(null),
      { maximumAge: 60_000, timeout: 5_000 },
    ),
  )
}

/** Farther than this from the car on Start, and Dodger checks you're at it: the guide follows the phone. */
export const AT_CAR_M = 150

/** How far the phone is from a point, in meters, from one quick fix; null without location permission or a fix. */
export function phoneDistanceFrom(at: LngLat): Promise<number | null> {
  if (state !== 'granted') return Promise.resolve(null)
  return new Promise((done) =>
    navigator.geolocation.getCurrentPosition(
      (pos) => done(haversineMeters([pos.coords.longitude, pos.coords.latitude], at)),
      () => done(null),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 5_000 },
    ),
  )
}
