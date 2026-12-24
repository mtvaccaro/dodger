/**
 * Which screen opens the app, from saved preferences alone:
 * - 'app': set up already (Home).
 * - 'homeSetup': set up before, and Settings → Home asked to change home and walk distance.
 * - 'onboarding': a first run (Welcome, then where the car is).
 * Someone who set home and walk distance before the car-first onboarding has onboarded and a home, so they go
 * straight to the app with their settings as they were.
 */
export type Entry = 'app' | 'homeSetup' | 'onboarding'

export function entryFor(p: { onboarded: boolean; home: unknown; welcomed?: boolean }): Entry {
  if (p.onboarded) return 'app'
  if (p.home || p.welcomed) return 'homeSetup'
  return 'onboarding'
}
