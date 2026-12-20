import { usePrefs } from '../store/prefs.ts'

/** A home on Berkeley Place near 7th Avenue, for a browser that hasn't been through onboarding. */
const DEMO_HOME: [number, number] = [-73.9765, 40.6742]

/**
 * Dev only: `?drive=3d` or `?drive=map` opens a drive from home in that view (Home plans it). A fresh browser skips
 * onboarding with a home in Park Slope, so the link works on any device on the LAN.
 */
export function seedDriveLink() {
  const q = new URLSearchParams(location.search)
  const v = q.get('drive')
  // Home previews (`?parked=`, `?intro=`, see Home.tsx) skip onboarding the same way.
  if (v !== '3d' && v !== 'map' && !q.has('parked') && !q.has('intro')) return
  const prefs = usePrefs.getState()
  if (!prefs.onboarded || !prefs.home) prefs.set({ onboarded: true, home: prefs.home ?? DEMO_HOME })
}
