import { useParking } from '../store/parking.ts'
import { isStandalone } from './platform.ts'

/**
 * Send feedback (FeedbackSheet.tsx, from the You tab): the person's words, an optional screenshot they pick, and enough
 * about the app and phone to find a bug. The parked block's name at most; no coordinates. Goes to api/feedback.js.
 */
export type Feedback = { message: string; screen: string; image: string | null }

/** Phone type, screen size, Home Screen app or browser. */
export function deviceLine(): string {
  const ua = navigator.userAgent
  const os = /iPhone OS ([\d_]+)/.exec(ua)?.[1]?.replace(/_/g, '.')
  const android = /Android ([\d.]+)/.exec(ua)?.[1]
  const phone = os ? `iPhone, iOS ${os}` : android ? `Android ${android}` : ua.slice(0, 120)
  return `${phone} · ${innerWidth}×${innerHeight} @${devicePixelRatio}x · ${isStandalone() ? 'Home Screen app' : 'browser'}${navigator.onLine ? '' : ' · offline'}`
}

/**
 * What was typed and picked, kept while the app is open, so closing the sheet (a tap outside it, say) doesn't lose it.
 * Cleared once the server takes it.
 */
export const draft: { message: string; image: string | null } = { message: '', image: null }

/** The server took it, or why not: too many sent (429), the server's side, or no connection. */
export type SendResult = 'ok' | 'limit' | 'server' | 'offline'

export async function sendFeedback(f: Feedback): Promise<SendResult> {
  try {
    const res = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: f.message,
        screen: f.screen,
        image: f.image,
        build: __BUILD__,
        device: deviceLine(),
        block: useParking.getState().car?.place ?? '',
      }),
    })
    if (res.ok) return 'ok'
    return res.status === 429 ? 'limit' : 'server'
  } catch {
    return 'offline'
  }
}
