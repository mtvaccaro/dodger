import { AccountGate } from './AccountGate.tsx'
import { useEffect } from 'react'
import { usePrefs } from '../store/prefs.ts'
import { captureAttribution, secondsSinceFirstSeen, track, trackOnce } from './analytics.ts'
import { Home } from './Home.tsx'
import { entryFor } from './firstRun.ts'
import { HomeSetup, type SetupStart } from './HomeSetup.tsx'
import { LocationAsk } from './LocationAsk.tsx'
import { NoteTool } from './NoteTool.tsx'
import { Onboarding, type OnboardStep } from './Onboarding.tsx'
import { Toasts } from './Toast.tsx'
import { launch } from './launch.ts'
import { isStandalone } from './platform.ts'

// Before anything rewrites the URL: keep the UTM tags of a first launch from a tagged link.
captureAttribution()

// Dev only: ?plan=<lat>,<lng> makes that point home, skips onboarding and opens the route view (Home.tsx).
if (import.meta.env.DEV) {
  const [lat, lng] = (new URLSearchParams(location.search).get('plan') ?? '').split(',').map(Number)
  if (Number.isFinite(lat) && Number.isFinite(lng)) usePrefs.getState().set({ home: [lng, lat], onboarded: true })
}

// Dev only: ?first=welcome|install|car|pick opens that onboarding screen, and ?first=where|home that HomeSetup screen,
// whatever this browser has saved. On a first run, ?ua=ios (or another ?ua=) opens on the install guide, as before.
const devQuery = import.meta.env.DEV ? new URLSearchParams(location.search) : null
const devUa = !!devQuery?.get('ua')
const devFirst = devQuery
  ? (() => {
      const f = devQuery.get('first')
      if (f === 'welcome' || f === 'install' || f === 'car' || f === 'pick') return { onboard: f as OnboardStep }
      if (f === 'where' || f === 'home') return { setup: f as SetupStart }
      return null
    })()
  : null

export default function App() {
  // Set up before (home and walk distance, or the car-first run): the app. Settings → Home: home setup. Else Welcome.
  const entry = usePrefs(entryFor)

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
      {devFirst?.onboard ? (
        <Onboarding initial={devFirst.onboard} />
      ) : devFirst?.setup ? (
        <HomeSetup start={devFirst.setup} doneLabel="Plan my route" onDone={() => {}} onBack={() => {}} onHere={() => {}} onSomewhere={() => {}} />
      ) : entry === 'app' ? (
        <Home />
      ) : entry === 'homeSetup' ? (
        <HomeSetup
          start="home"
          doneLabel="Save"
          onDone={() => usePrefs.getState().set({ onboarded: true })}
          onBack={() => usePrefs.getState().set({ onboarded: true })}
        />
      ) : (
        <Onboarding initial={devUa ? 'install' : 'welcome'} />
      )}
      {/* The location ask, wherever something asks for your position (and for ?ask= previews in dev). */}
      <LocationAsk />
      {/* The account ask or wall, before a route, a drive or a saved spot (accountGate.ts). */}
      <AccountGate />
      <Toasts />
      {/* Matt's Note tool, on his phone only. */}
      <NoteTool />
    </>
  )
}
