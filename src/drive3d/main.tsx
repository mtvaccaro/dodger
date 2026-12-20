import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { installMockGps } from '../dev/mockGps.ts'
import { LocationAsk } from '../ui/LocationAsk.tsx'
import { DriveView } from './DriveView.tsx'

// Under `npm run dev`, /gps.html can stand in for GPS.
if (import.meta.env.DEV) installMockGps()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DriveView />
    <LocationAsk />
  </StrictMode>,
)
