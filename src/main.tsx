import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import './index.css'
import App from './ui/App.tsx'
import { installMockGps } from './dev/mockGps.ts'
import { seedDriveLink } from './dev/driveLink.ts'
import { seedStats } from './dev/seedStats.ts'
import { watchForUpdates } from './ui/appUpdate.ts'

// Under `npm run dev`, /gps.html can stand in for GPS. Not in production builds.
if (import.meta.env.DEV) installMockGps()
if (import.meta.env.DEV) seedDriveLink()
if (import.meta.env.DEV) seedStats()
watchForUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
