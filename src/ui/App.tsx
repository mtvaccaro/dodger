import { useEffect, useState } from 'react'
import { usePrefs } from '../store/prefs.ts'
import { captureAttribution, secondsSinceFirstSeen, track, trackOnce } from './analytics.ts'
import { Home } from './Home.tsx'
import { InstallGate } from './InstallGate.tsx'
import { LocationAsk } from './LocationAsk.tsx'
import { Onboarding } from './Onboarding.tsx'
import { Toasts } from './Toast.tsx'
import { launch } from './launch.ts'
import { inAppBrowser, installSkipped, isIOS, isStandalone } from './platform.ts'

// Before anything rewrites the URL: keep the UTM tags of a first launch from a tagged link.
captureAttribution()

// Dev only: ?plan=<lat>,<lng> makes that point home, skips onboarding and opens the route view (Home.tsx).
if (import.meta.env.DEV) {
  const [lat, lng] = (new URLSearchParams(location.search).get('plan') ?? '').split(',').map(Number)
  if (Number.isFinite(lat) && Number.isFinite(lng)) usePrefs.getState().set({ home: [lng, lat], onboarded: true })
}

export default function App() {
  const onboarded = usePrefs((p) => p.onboarded && !!p.home)
  // iPhone in the browser: install first, before any setup that wouldn't carry over to the Home Screen app.
  // Any in-app browser gets sent out to a real one first.
  const [gate, setGate] = useState(() => !onboarded && ((isIOS && !isStandalone()) || inAppBrowser) && !installSkipped())

  useEffect(() => {
    // Once per session: the event weekly retention counts.
    if (!sessionStorage.getItem('dodger.launched')) {
      sessionStorage.setItem('dodger.launched', '1')
      track('app_opened', {
        from_push: launch.fromPush,
        onboarded: usePrefs.getState().onboarded,
        days_since_first_seen: Math.floor(secondsSinceFirstSeen() / 86400),
      })
    }
    // iPhone gives no install event, so the first launch from the Home Screen counts as the install. Android's
    // prompt counts it first (InstallGate), and the two share storage there, so it's never counted twice.
    if (isStandalone()) trackOnce('install_added_to_home_screen', 'device', { method: 'first_launch' })
  }, [])

  return (
    <>
      {gate ? <InstallGate onSkip={() => setGate(false)} /> : onboarded ? <Home /> : <Onboarding />}
      {/* The location ask, wherever something asks for your position (and for ?ask= previews in dev). */}
      <LocationAsk />
      <Toasts />
    </>
  )
}
