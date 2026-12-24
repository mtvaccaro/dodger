import { deviceId, uuid } from './device.ts'
import { simActive, simEvent } from '../dev/sim/bus.ts'
import { useSession } from '../store/session.ts'
import { browser, isStandalone, platform } from './platform.ts'

/**
 * The tracking plan: acquisition (landing page, install), activation (onboarding, first route, first saved spot) and
 * retention (opens, moving the car, coming back on cleaning day). The landing page sends its own events from
 * site/index.html with the same device id and first-touch record.
 */
export type TrackEvent =
  // Acquisition and install
  | 'install_prompt_shown'
  | 'install_prompt_dismissed'
  | 'install_added_to_home_screen'
  // Onboarding
  | 'walkthrough_started'
  | 'walkthrough_step_viewed'
  | 'walkthrough_step_completed'
  | 'walkthrough_skipped'
  | 'walkthrough_completed'
  | 'home_set'
  // Location
  | 'location_permission_prompted'
  | 'location_ask_skipped'
  | 'report_sent'
  | 'feedback_sent'
  | 'sign_photo_sent'
  | 'sign_photo_share_changed'
  | 'location_permission_granted'
  | 'location_permission_denied'
  // Routes and drives
  | 'route_requested'
  | 'route_generated'
  | 'route_generation_failed'
  | 'drive_started'
  | 'route_follow_abandoned'
  | 'route_end_reached'
  | 'camera_heads_up_shown'
  | 'voice_toggled'
  | 'route_extended'
  | 'route_rerouted'
  | 'route_reroute_failed'
  // Activation
  | 'spot_saved'
  | 'spot_corrected'
  | 'park_guess_shown'
  | 'park_guess_dismissed'
  | 'car_moved_ask_shown'
  | 'car_moved_ask_answered'
  // Reminders
  | 'reminder_soft_ask_shown'
  | 'reminder_soft_ask_dismissed'
  | 'push_permission_granted'
  | 'push_permission_denied'
  | 'reminder_created'
  | 'reminder_opened'
  // Best time to move and trip mode
  | 'best_move_found'
  | 'best_move_shown'
  | 'trip_opened'
  | 'trip_set'
  | 'trip_cleared'
  // Accounts
  | 'account_ask_shown'
  | 'account_ask_dismissed'
  | 'account_code_sent'
  | 'account_error'
  | 'account_wall_shown'
  | 'account_wall_signed_in'
  | 'account_wall_left'
  | 'signed_in'
  | 'signed_out'
  | 'account_deleted'
  // Retention
  | 'app_opened'
  | 'moved_car'
  | 'returned_next_cleaning_day'
  // Stats and the Victory Lap
  | 'stats_viewed'
  | 'lap_shown'
  | 'lap_closed'
  | 'lap_replayed'
  | 'lap_shared'
  | 'record_set'

type Props = Record<string, string | number | boolean | null>

const TOKEN = import.meta.env.VITE_MIXPANEL_TOKEN as string | undefined

const FIRST_TOUCH = 'dodger.firstTouch'
const FIRST_SEEN = 'dodger.firstSeen'
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

/**
 * Where this device first came from, kept for good: the UTM tags and referring site of the first visit, to the landing
 * page or straight to the app. The landing page writes the same record (site/index.html), and they share storage
 * except in an iPhone Home Screen app, which starts its own.
 */
function firstTouch(): Props {
  try {
    const saved = localStorage.getItem(FIRST_TOUCH)
    if (saved) return JSON.parse(saved) as Props
    const q = new URLSearchParams(location.search)
    const ref = document.referrer ? new URL(document.referrer).hostname : ''
    const touch: Props = {
      first_landing_page: location.pathname.startsWith('/app') ? 'app' : 'landing',
      first_referrer_domain: ref && ref !== location.hostname ? ref : null,
    }
    for (const k of UTM) touch[`first_${k}`] = q.get(k)
    localStorage.setItem(FIRST_TOUCH, JSON.stringify(touch))
    return touch
  } catch {
    return {}
  }
}

/** When this device first opened the landing page or the app, for time to value. */
export function firstSeen(): number {
  try {
    const v = Number(localStorage.getItem(FIRST_SEEN))
    if (v > 0) return v
    const now = Date.now()
    localStorage.setItem(FIRST_SEEN, String(now))
    return now
  } catch {
    return Date.now()
  }
}

/**
 * Send one event to Mixpanel through its SDK. The anonymous device id is the distinct id; no coordinates or
 * addresses go in event properties. Without a token (local dev) events go to the console.
 */
export function track(event: TrackEvent, props: Props = {}) {
  // The drive simulator logs events instead of sending them, so simulated drives stay out of Mixpanel.
  if (__SIM__ && simActive()) return simEvent('track', { event, ...props })
  // Analytics must never take the app down with it.
  try {
    send(event, props)
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[track] failed', event, e)
  }
}

type Mixpanel = typeof import('mixpanel-browser').default
let sdk: Promise<Mixpanel | null> | null = null

/**
 * The Mixpanel SDK, loaded in its own chunk on first use. It records every session for replay and heatmaps with the
 * least masking it allows: all text and inputs visible, images not blocked. (The SDK always masks email, tel,
 * password and hidden inputs.) Anything under `.mp-mask` is masked: the address search, so a typed home address
 * never reaches Mixpanel, and the device id on the privacy note. The map is a WebGL canvas, which replay doesn't
 * capture, so it shows as blank. The privacy note (privacyText.ts) describes this; keep them in step.
 */
function mixpanel(): Promise<Mixpanel | null> {
  if (!TOKEN) return Promise.resolve(null)
  sdk ??= import('mixpanel-browser')
    .then(({ default: mp }) => {
      mp.init(TOKEN, {
        persistence: 'localStorage',
        autocapture: false,
        track_pageview: false,
        record_sessions_percent: 100,
        record_heatmap_data: true,
        record_mask_all_text: false,
        record_mask_all_inputs: false,
        record_mask_text_selector: '.mp-mask',
        record_mask_input_selector: '.mp-mask',
        record_block_selector: '',
        record_collect_fonts: true,
      })
      // Signed out, the device id is the distinct id, so app events, landing page events and push deliveries join up.
      // Signed in, the account's user id is, with the device id kept as $device_id so earlier events join the user.
      mp.register({ distinct_id: deviceId(), $device_id: deviceId(), platform, browser })
      const user = accountUserId()
      if (user) mp.identify(user)
      return mp
    })
    .catch(() => null)
  return sdk
}

/** The account's user id for analytics while a session is kept on this phone (signed in, or ended); null signed out. */
function accountUserId(): string | null {
  const s = useSession.getState()
  return s.session && s.session.token !== 'dev-fake' ? s.session.user.id : null
}

// Sign-in identifies this device's events as the user's; sign-out goes back to the anonymous device id.
useSession.subscribe((s, prev) => {
  if (!TOKEN || s.session?.user.id === prev.session?.user.id) return
  void mixpanel().then((mp) => {
    if (!mp) return
    const user = accountUserId()
    if (user) mp.identify(user)
    else {
      mp.reset()
      mp.register({ distinct_id: deviceId(), $device_id: deviceId(), platform, browser })
    }
  })
})

function send(event: TrackEvent, props: Props) {
  firstSeen()
  const properties = { standalone: isStandalone(), ...firstTouch(), ...props }
  if (!TOKEN) {
    if (import.meta.env.DEV) console.debug('[track]', event, props)
    return
  }
  const time = Date.now()
  void mixpanel().then((mp) => {
    if (mp) return mp.track(event, { ...properties, time })
    // The SDK didn't load (blocked, say): post straight to the ingestion API instead.
    const body = {
      event,
      properties: {
        token: TOKEN,
        distinct_id: accountUserId() ?? deviceId(),
        $device_id: deviceId(),
        time,
        $insert_id: uuid(),
        platform,
        browser,
        ...properties,
      },
    }
    return fetch('https://api-js.mixpanel.com/track', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
      body: JSON.stringify([body]),
    }).catch(() => {})
  })
}

/** Track an event once per key for this device (e.g. once per parked spot). Returns whether it was sent. */
export function trackOnce(event: TrackEvent, key: string, props?: Props) {
  const k = `dodger.tracked.${event}.${key}`
  if (localStorage.getItem(k)) return false
  localStorage.setItem(k, '1')
  track(event, props)
  return true
}

/** Read the first-touch record now, so a launch from a tagged link is kept before anything rewrites the URL. */
export function captureAttribution() {
  firstTouch()
  firstSeen()
  // Start the session recording at launch, not at the first event.
  void mixpanel()
}

/** Seconds since this device was first seen. */
export const secondsSinceFirstSeen = () => Math.round((Date.now() - firstSeen()) / 1000)

/** The route being driven right now, so a spot saved from it can say which route led there. */
let drive: { routeId: string; startedAt: number } | null = null
export function startDrive(routeId: string) {
  drive = { routeId, startedAt: Date.now() }
}
/** The drive ended: returns what it was, for the event that ends it. */
export function endDrive() {
  const d = drive
  drive = null
  return d
}
export const currentDrive = () => drive
