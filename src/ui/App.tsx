import { useEffect, useState } from 'react'
import { usePrefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { Home } from './Home.tsx'
import { InstallGate } from './InstallGate.tsx'
import { LocationAsk } from './LocationAsk.tsx'
import { Onboarding } from './Onboarding.tsx'
import { Toasts } from './Toast.tsx'
import { inAppBrowser, installSkipped, isIOS, isStandalone } from './platform.ts'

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
    if (isStandalone() && !sessionStorage.getItem('dodger.launched')) {
      sessionStorage.setItem('dodger.launched', '1')
      track('app_launched_standalone')
    }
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
