import { useEffect, useState } from 'react'
import { usePrefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { Home } from './Home.tsx'
import { InstallGate } from './InstallGate.tsx'
import { Onboarding } from './Onboarding.tsx'
import { inAppBrowser, installSkipped, isIOS, isStandalone } from './platform.ts'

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

  if (gate) return <InstallGate onSkip={() => setGate(false)} />
  return onboarded ? <Home /> : <Onboarding />
}
