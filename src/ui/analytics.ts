import { deviceId, uuid } from './device.ts'
import { browser, isStandalone, platform } from './platform.ts'

/** The beta funnel, from the landing page to coming back on the next cleaning day. */
export type FunnelEvent =
  | 'install_prompt_shown'
  | 'install_prompt_dismissed'
  | 'install_accepted'
  | 'app_launched_standalone'
  | 'onboarding_completed'
  | 'route_built'
  | 'drive_started'
  | 'spot_saved'
  | 'reminder_soft_ask_shown'
  | 'reminder_soft_ask_dismissed'
  | 'push_permission_granted'
  | 'push_permission_denied'
  | 'calendar_exported'
  | 'push_opened'
  | 'moved_car'
  | 'returned_next_cleaning_day'
  | 'location_ask_shown'
  | 'location_ask_accepted'
  | 'location_ask_skipped'
  | 'location_denied'

const TOKEN = import.meta.env.VITE_MIXPANEL_TOKEN as string | undefined

/**
 * Send one event to Mixpanel's ingestion API. No SDK, no cookies: the anonymous device id is the distinct id, and
 * no coordinates or addresses ever go in properties. Without a token (local dev) events go to the console.
 */
export function track(event: FunnelEvent, props: Record<string, string | number | boolean | null> = {}) {
  // Analytics must never take the app down with it.
  try {
    send(event, props)
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[track] failed', event, e)
  }
}

function send(event: FunnelEvent, props: Record<string, string | number | boolean | null>) {
  const properties = {
    token: TOKEN,
    distinct_id: deviceId(),
    time: Date.now(),
    $insert_id: uuid(),
    platform,
    browser,
    standalone: isStandalone(),
    ...props,
  }
  if (!TOKEN) {
    if (import.meta.env.DEV) console.debug('[track]', event, props)
    return
  }
  void fetch('https://api-js.mixpanel.com/track', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
    body: JSON.stringify([{ event, properties }]),
  }).catch(() => {})
}

/** Track an event once per key for this device (e.g. once per parked spot). */
export function trackOnce(event: FunnelEvent, key: string, props?: Record<string, string | number | boolean | null>) {
  const k = `dodger.tracked.${event}.${key}`
  if (localStorage.getItem(k)) return
  localStorage.setItem(k, '1')
  track(event, props)
}
