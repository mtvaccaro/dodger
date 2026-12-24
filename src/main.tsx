import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import './index.css'
import App from './ui/App.tsx'
import { installMockGps } from './dev/mockGps.ts'
import { seedDriveLink } from './dev/driveLink.ts'
import { seedStats } from './dev/seedStats.ts'
import { watchForUpdates } from './ui/appUpdate.ts'
import { onRemoteParking, startSync } from './store/sync.ts'
import { useSession } from './store/session.ts'
import { afterRemoteChange, syncReminders } from './ui/parkActions.ts'
import { startTrialClock } from './ui/account.ts'
import { installNativeFetch } from './native.ts'

// The iOS app: /api calls go to the site.
installNativeFetch()
// The drive simulator (sim.html) runs the app in a frame with `?sim`: it takes over GPS and the clock before anything
// renders. Dev server and Vercel previews only; compiled out of production builds.
const simulated = __SIM__ && new URLSearchParams(location.search).has('sim')
if (simulated) await (await import('./dev/sim/agent.ts')).installSimAgent()
// Under `npm run dev`, /gps.html can stand in for GPS. Not in production builds.
if (import.meta.env.DEV && !simulated) installMockGps()
if (import.meta.env.DEV) seedDriveLink()
if (import.meta.env.DEV) seedStats()
watchForUpdates()
// Accounts: keeps a signed-in device in step with the server. Signed out, it does nothing.
startSync()
// Accounts: this phone's free day (accountGate.ts).
startTrialClock()
// A car parked or moved on another phone, a new move time or other reminder settings: this phone's reminders and
// morning routes follow. Signing in sends the spot again, which lists this device under the account.
onRemoteParking(() => void afterRemoteChange())
useSession.subscribe((s, prev) => {
  if (s.status === 'signed-in' && prev.status !== 'signed-in') void syncReminders()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
