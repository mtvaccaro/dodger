import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import './index.css'
import App from './ui/App.tsx'
import { installMockGps } from './dev/mockGps.ts'
import { seedDriveLink } from './dev/driveLink.ts'

// Under `npm run dev`, /gps.html can stand in for GPS. Not in production builds.
if (import.meta.env.DEV) installMockGps()
if (import.meta.env.DEV) seedDriveLink()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
