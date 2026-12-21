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
import { syncReminders } from './ui/parkActions.ts'
import { markAccountCohort } from './ui/account.ts'

// Under `npm run dev`, /gps.html can stand in for GPS. Not in production builds.
if (import.meta.env.DEV) installMockGps()
if (import.meta.env.DEV) seedDriveLink()
if (import.meta.env.DEV) seedStats()
watchForUpdates()
// Accounts: keeps a signed-in device in step with the server. Signed out, it does nothing.
startSync()
// Accounts: was this phone in use before the account wall shipped? (accountGate.ts)
markAccountCohort()
// A car parked or moved on another phone: this phone's reminders follow it. Signing in sends the spot again, which
// lists this device under the account.
onRemoteParking(() => void syncReminders())
useSession.subscribe((s, prev) => {
  if (s.status === 'signed-in' && prev.status !== 'signed-in') void syncReminders()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
