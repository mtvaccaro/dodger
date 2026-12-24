import { bearerToken } from '../store/session.ts'
import { useSyncExternalStore } from 'react'
import type { Reminder, SkipReminder } from '../engine/reminders.ts'
import type { Borough } from '../engine/types.ts'
import type { AlertKinds } from '../store/prefs.ts'
import { deviceId } from './device.ts'
import { isStandalone, platform, pushSupported } from './platform.ts'

/**
 * Web Push from the app's side: subscribe this device, tell the server about the parked spot, and remember what the
 * server confirmed, so the app only says reminders are on when something will actually arrive.
 */

export type PushStatus =
  /** Subscribed and the server has the subscription. */
  | 'on'
  /** Not asked yet. */
  | 'off'
  /** The user said no (or turned it off in settings). */
  | 'denied'
  /** This browser can't (iPhone outside the Home Screen, an in-app browser, old iOS). */
  | 'unsupported'

const STATE_KEY = 'dodger.push'
const CHOICE_KEY = 'dodger.reminderChoice'

/**
 * What this device answered when Dodger asked about reminders, so it asks once and not on every park:
 * push (turned them on), calendar (chose the calendar instead), declined ("Not now" or the system prompt said no),
 * off (turned them off in Reminders). null: never asked.
 */
export type ReminderChoice = 'push' | 'calendar' | 'declined' | 'off' | null

// Dev only: ?push=on|off|denied|unsupported fakes this browser's push state, and ?choice=push|calendar|declined|off
// what it answered before, to preview each step of the flow after Save spot on the dev server. With ?push=on the
// server is faked too: it confirms every spot.
const devParams = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
const devPush = devParams?.get('push') as PushStatus | null | undefined
const devChoice = devParams?.get('choice')
if (devChoice && typeof localStorage !== 'undefined')
  localStorage.setItem(CHOICE_KEY, devChoice === 'none' ? '' : devChoice)
let devOn = devPush === 'on'

export function reminderChoice(): ReminderChoice {
  try {
    return (localStorage.getItem(CHOICE_KEY) || null) as ReminderChoice
  } catch {
    return null
  }
}
export function setReminderChoice(c: Exclude<ReminderChoice, null>) {
  localStorage.setItem(CHOICE_KEY, c)
  emit()
}
export function useReminderChoice(): ReminderChoice {
  return useSyncExternalStore((f) => {
    listeners.add(f)
    return () => void listeners.delete(f)
  }, reminderChoice)
}
type Saved = { endpoint: string; at: number }

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())

/** A spot is on its way to the server; the app says "Scheduling" rather than "not scheduled" meanwhile. */
let syncing = false
export function setSyncing(v: boolean) {
  syncing = v
  emit()
}
export function useSyncing() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    () => syncing,
  )
}

function saved(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null')
  } catch {
    return null
  }
}

export function pushStatus(): PushStatus {
  if (devPush === 'on') return devOn ? 'on' : 'off'
  if (devPush === 'off' || devPush === 'denied' || devPush === 'unsupported') return devFake ?? devPush
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission === 'granted' && saved()) return 'on'
  return 'off'
}

export function usePushStatus(): PushStatus {
  return useSyncExternalStore((f) => {
    listeners.add(f)
    return () => void listeners.delete(f)
  }, pushStatus)
}

async function api(path: string, method: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = body ? { 'Content-Type': 'application/json' } : {}
  // Signed in: the server lists this device under the account, so a move on another phone cancels its reminders.
  const token = bearerToken()
  if (token) headers.Authorization = `Bearer ${token}`
  return fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined })
}

/** The service worker, or null if it isn't running (dev server, or it hasn't installed yet). */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 8000))
  return Promise.race([navigator.serviceWorker.ready, timeout])
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export type EnableResult = 'on' | 'denied' | 'unsupported' | 'unavailable'

/**
 * Ask for permission (must run from a tap: iPhone refuses otherwise), subscribe, and register with the server.
 * 'unavailable' means the browser said yes but the server couldn't take it, so the caller should offer the calendar.
 */
export async function enablePush(): Promise<EnableResult> {
  if (devPush) return devEnable()
  if (!pushSupported()) return 'unsupported'
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  emit()
  if (permission !== 'granted') return 'denied'
  return (await subscribe()) ? 'on' : 'unavailable'
}

/** Subscribe (or reuse the subscription) and send it to the server. Safe to call on every launch. */
export async function subscribe(): Promise<boolean> {
  try {
    const reg = await registration()
    if (!reg) return false
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      const res = await api('/api/push/subscribe', 'GET')
      if (!res.ok) return false
      const { key } = (await res.json()) as { key: string }
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
    }
    const res = await api('/api/push/subscribe', 'POST', {
      deviceId: deviceId(),
      subscription: sub.toJSON(),
      platform,
      standalone: isStandalone(),
    })
    if (!res.ok) return false
    localStorage.setItem(STATE_KEY, JSON.stringify({ endpoint: sub.endpoint, at: Date.now() } satisfies Saved))
    emit()
    return true
  } catch (e) {
    console.warn('push subscribe failed', e)
    return false
  }
}

/** On launch: re-send the subscription (it can rotate) and forget it if permission was revoked in Settings. */
export async function refreshPush() {
  if (!pushSupported() || !saved()) return
  if (Notification.permission !== 'granted') {
    localStorage.removeItem(STATE_KEY)
    emit()
    return
  }
  await subscribe()
  await retryClearSpot()
}

export type SpotForServer = {
  carId: string
  faceId: string
  /** "6th Avenue, 3rd Street → 4th Street, west side". No coordinates go to the server. */
  label: string
  deadline: Date
  /** The deadline is a street sweep, which a live ASP suspension can call off (the server then tells the driver). */
  sweep: boolean
  /** Whose 311 suspensions apply; left out for spots saved before boroughs, which the server reads as Brooklyn. */
  borough?: Borough
  reminders: (Reminder | SkipReminder)[]
}

/** Tell the server about the parked spot. Returns whether it scheduled the reminders. */
export async function syncSpot(spot: SpotForServer, kinds: AlertKinds): Promise<boolean> {
  if (pushStatus() !== 'on') return false
  if (devPush) return new Promise((r) => setTimeout(() => r(true), 900))
  try {
    const res = await api('/api/push/spot', 'PUT', {
      deviceId: deviceId(),
      spot: {
        carId: spot.carId,
        faceId: spot.faceId,
        label: spot.label,
        deadline: spot.deadline.toISOString(),
        sweep: spot.sweep,
        ...(spot.borough ? { borough: spot.borough } : {}),
        // Every reminder goes up with the choices; the server schedules only the chosen ones.
        kinds,
        reminders: spot.reminders.map((r) => ({
          kind: r.kind,
          at: r.at.toISOString(),
          title: r.title,
          body: r.body,
          path: r.url ? new URL(r.url).pathname + new URL(r.url).search : '/app/',
        })),
      },
    })
    // The server lost this device (expired, or the push service dropped it): subscribe again and retry once.
    if (res.status === 404 && (await subscribe())) return syncSpot(spot, kinds)
    // The new spot replaced the old one on the server, cancelling its reminders: nothing left to clear.
    if (res.ok) setClearPending(false)
    return res.ok
  } catch {
    return false
  }
}

const CLEAR_KEY = 'dodger.push.clearPending'
const clearPending = () => {
  try {
    return localStorage.getItem(CLEAR_KEY) === '1'
  } catch {
    return false
  }
}
const setClearPending = (on: boolean) => {
  try {
    if (on) localStorage.setItem(CLEAR_KEY, '1')
    else localStorage.removeItem(CLEAR_KEY)
  } catch {
    // Private mode: the next launch sends the spot (or its absence) again anyway.
  }
}

/**
 * Cancel the spot's reminders on the server (moved the car, or turned reminders off). `unlink` (sign-out, sent while
 * the session still works) also takes this device off the account, so another phone's car can't cancel its reminders.
 * If it can't get through (offline), it's remembered and tried again when the phone is back online or Dodger comes
 * back to the front, until it does or a new spot replaces the old one. Returns whether the server took it.
 */
export async function clearSpot(o: { unlink?: boolean } = {}): Promise<boolean> {
  if (devPush) return true
  if (!saved()) return true
  setClearPending(true)
  try {
    const res = await api('/api/push/spot', 'DELETE', { deviceId: deviceId(), ...(o.unlink ? { unlink: true } : {}) })
    // 4xx: the server won't take it however often it's sent (no such device, a bad request). Only retry the rest.
    if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) setClearPending(false)
    return res.ok
  } catch {
    return false
  }
}

/** A cancel that didn't get through earlier: send it again. */
export async function retryClearSpot() {
  if (clearPending()) await clearSpot()
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('online', () => void retryClearSpot())
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void retryClearSpot())
}

/** A push right now, to prove the pipeline works. */
export async function sendTestPush(body: string): Promise<boolean> {
  try {
    const res = await api('/api/push/test', 'POST', { deviceId: deviceId(), body })
    return res.ok
  } catch {
    return false
  }
}

/**
 * "Turn off reminders": forget this device on the server (which cancels its reminders), drop the subscription, and
 * remember the choice so the next park doesn't ask again. The browser keeps its permission; Turn on reminders
 * subscribes again without a prompt.
 */
export async function disablePush() {
  setReminderChoice('off')
  if (devPush) {
    devOn = false
    devFake = 'off'
    emit()
    return
  }
  await api('/api/push/subscribe', 'DELETE', { deviceId: deviceId() }).catch(() => {})
  setClearPending(false)
  try {
    const sub = await (await registration())?.pushManager.getSubscription()
    await sub?.unsubscribe()
  } catch {
    // Nothing to drop.
  }
  localStorage.removeItem(STATE_KEY)
  emit()
}

// Dev only: what the fake permission prompt answered. ?push=off asks and says yes; ?push=denied stays denied.
let devFake: PushStatus | null = null
async function devEnable(): Promise<EnableResult> {
  await new Promise((r) => setTimeout(r, 600))
  if (devPush === 'unsupported') return 'unsupported'
  if (devPush === 'denied') return 'denied'
  devOn = true
  devFake = 'on'
  emit()
  return 'on'
}
