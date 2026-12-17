import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CalendarEdits } from '../engine/calendar.ts'
import type { CarSize } from '../engine/car.ts'
import type { LngLat } from '../engine/geo.ts'
import { DEFAULT_ZONES, type ZoneLimits } from '../engine/zones.ts'

export type Prefs = {
  onboarded: boolean
  home: LngLat | null
  zones: ZoneLimits
  carSize: CarSize
  /** Prefer the right-hand curb on one-way streets (easier parallel parking for some drivers). */
  rightSidePreferred: boolean
  /** Use the public school calendar for SCHOOL DAYS signs. */
  schoolHolidays: boolean
  calendarEdits: CalendarEdits
  /** Show the Red "Desperation" zone on the map and route. */
  expandRed: boolean
}

type Actions = { set: (patch: Partial<Prefs>) => void; reset: () => void }

const DEFAULTS: Prefs = {
  onboarded: false,
  home: null,
  zones: DEFAULT_ZONES,
  carSize: 'sedan',
  rightSidePreferred: false,
  schoolHolidays: true,
  calendarEdits: {},
  expandRed: false,
}

/** Preferences live in localStorage under "dodger.prefs". */
export const usePrefs = create<Prefs & Actions>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      set: (patch) => set(patch),
      reset: () => set(DEFAULTS),
    }),
    { name: 'dodger.prefs', version: 1 },
  ),
)
