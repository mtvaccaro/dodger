import { useEffect, useState } from 'react'

/** What this browser can do: install to the Home Screen, receive push, and which one it is (for analytics). */

// Dev only: ?ua=ios, chrome-ios, firefox-ios, edge-ios, ios-old-chrome or instagram previews those browsers.
const fakeUa =
  import.meta.env.DEV && typeof location !== 'undefined'
    ? (
        {
          ios: 'iPhone OS 18_2 Safari',
          'chrome-ios': 'iPhone OS 18_2 CriOS/131.0 Safari',
          'firefox-ios': 'iPhone OS 18_2 FxiOS/133.0 Safari',
          'edge-ios': 'iPhone OS 18_2 EdgiOS/131.0 Safari',
          'ios-old-chrome': 'iPhone OS 16_1 CriOS/120.0 Safari',
          instagram: 'iPhone OS 18_2 Instagram',
        } as Record<string, string>
      )[new URLSearchParams(location.search).get('ua') ?? '']
    : undefined
const ua = fakeUa ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent)

// iPadOS reports itself as a Mac; touch points give it away.
export const isIOS =
  /iPad|iPhone|iPod/.test(ua) ||
  (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
export const isAndroid = /Android/.test(ua)

/**
 * Browsers inside other apps (Instagram, Facebook, TikTok, Gmail's and Google's own, LinkedIn, Snapchat, X). On
 * iPhone they can't add to the Home Screen, and on both platforms push and storage are unreliable.
 */
export const inAppBrowser =
  /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|GSA\/|Twitter|LinkedInApp|Snapchat|TikTok|musical_ly|Bytedance|Pinterest|GmailApp/i.test(
    ua,
  )

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  // The iOS app is installed by definition: no install guide, no Home Screen steps.
  if (__NATIVE__) return true
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export const platform: 'ios' | 'android' | 'desktop' = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop'

export const browser = inAppBrowser
  ? 'in-app'
  : /SamsungBrowser/.test(ua)
    ? 'samsung'
    : /FxiOS|Firefox/.test(ua)
      ? 'firefox'
      : /EdgiOS|Edg\//.test(ua)
        ? 'edge'
        : /CriOS|Chrome/.test(ua)
          ? 'chrome'
          : /Safari/.test(ua)
            ? 'safari'
            : 'other'

/** The browser's name as people know it, for instructions ("Tap Share in Chrome's address bar"). */
export const browserName =
  { safari: 'Safari', chrome: 'Chrome', firefox: 'Firefox', edge: 'Edge', samsung: 'Samsung Internet' }[
    browser as string
  ] ?? 'your browser'

/** Web Push works here: on iPhone only once Dodger is on the Home Screen (iOS 16.4+). */
export function pushSupported(): boolean {
  if (typeof window === 'undefined') return false
  // WKWebView has no Web Push; the iOS app needs native push (APNs), docs/native-ios.md.
  if (__NATIVE__) return false
  const apis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (!apis) return false
  return isIOS ? isStandalone() : !inAppBrowser
}

/** iOS version, e.g. 17.4, or null off iOS. */
export function iosVersion(): number | null {
  const m = ua.match(/OS (\d+)_(\d+)/)
  return isIOS && m ? Number(`${m[1]}.${m[2]}`) : null
}

/** Push on iPhone needs iOS 16.4 or later. */
export const iosTooOld = (() => {
  const v = iosVersion()
  return v != null && v < 16.4
})()

// Android's install prompt, held until we show our own button.
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // no mini-infobar; we offer our own button at the right moment
    deferred = e as InstallPrompt
    listeners.forEach((f) => f())
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    listeners.forEach((f) => f())
  })
}

export const canPromptInstall = () => !!deferred
export function onInstallChange(f: () => void) {
  listeners.add(f)
  return () => void listeners.delete(f)
}

/** Show Android's install dialog. Resolves to whether the user installed. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  const p = deferred
  deferred = null
  await p.prompt()
  const { outcome } = await p.userChoice
  listeners.forEach((f) => f())
  return outcome === 'accepted'
}

const SKIP_KEY = 'dodger.installSkipped'
/** The iPhone install screen was skipped with "Continue in browser". */
export const installSkipped = () => localStorage.getItem(SKIP_KEY) === '1'
export const skipInstall = () => localStorage.setItem(SKIP_KEY, '1')

/** Whether Android's install dialog is on offer right now. */
export function useCanInstall() {
  const [can, setCan] = useState(canPromptInstall)
  useEffect(() => onInstallChange(() => setCan(canPromptInstall())), [])
  return can
}

/**
 * iPhone browsers other than Safari can only add to the Home Screen from iOS 16.4. Before that, and in browsers we
 * don't know the steps for, the reliable path is Safari.
 */
export const iosNeedsSafari = isIOS && !inAppBrowser && browser !== 'safari' && iosTooOld
