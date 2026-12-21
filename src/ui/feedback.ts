import { useParking } from '../store/parking.ts'
import { isStandalone } from './platform.ts'

/**
 * Send feedback (FeedbackSheet.tsx, from Settings): the person's words, an optional screenshot they pick, and enough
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

/** Resolves true when the server took it. */
export async function sendFeedback(f: Feedback): Promise<boolean> {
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
    return res.ok
  } catch {
    return false
  }
}
