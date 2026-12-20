import { useSyncExternalStore } from 'react'
import type { Reminder } from '../engine/reminders.ts'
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
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission === 'granted' && saved()) return 'on'
  return 'off'
}

export function usePushStatus(): PushStatus {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    pushStatus,
  )
}

async function api(path: string, method: string, body?: unknown): Promise<Response> {
  return fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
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
}

export type SpotForServer = {
  carId: string
  faceId: string
  /** "6th Avenue, 3rd Street → 4th Street, west side". No coordinates go to the server. */
  label: string
  deadline: Date
  reminders: Reminder[]
}

/** Tell the server about the parked spot. Returns whether it scheduled the reminders. */
export async function syncSpot(spot: SpotForServer): Promise<boolean> {
  if (pushStatus() !== 'on') return false
  try {
    const res = await api('/api/push/spot', 'PUT', {
      deviceId: deviceId(),
      spot: {
        carId: spot.carId,
        faceId: spot.faceId,
        label: spot.label,
        deadline: spot.deadline.toISOString(),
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
    if (res.status === 404 && (await subscribe())) return syncSpot(spot)
    return res.ok
  } catch {
    return false
  }
}

/** Cancel the spot's reminders on the server (moved the car, or turned reminders off). */
export async function clearSpot() {
  if (!saved()) return
  await api('/api/push/spot', 'DELETE', { deviceId: deviceId() }).catch(() => {})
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
