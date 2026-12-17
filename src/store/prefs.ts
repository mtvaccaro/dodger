import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CalendarEdits } from '../engine/calendar.ts'
import type { CarSize } from '../engine/car.ts'
import type { LngLat } from '../engine/geo.ts'
import { DEFAULT_ZONES, type PaintedBlocks, type ZoneLimits } from '../engine/zones.ts'

export type Prefs = {
  onboarded: boolean
  home: LngLat | null
  zones: ZoneLimits
  /** null until you paint: the suggested painting applies (see suggestedPaint). Blocks painted "always" or "never", by street segment, overriding walk time. */
  painted: PaintedBlocks | null
  carSize: CarSize
  /** Prefer the right-hand curb on one-way streets (easier parallel parking for some drivers). */
  rightSidePreferred: boolean
  /** Use the public school calendar for SCHOOL DAYS signs. */
  schoolHolidays: boolean
  calendarEdits: CalendarEdits
  /** Show the Red "Desperation" zone on the map and route. */
  expandRed: boolean
  /** Which move reminders to send, for every spot. */
  alerts: AlertKinds
}

export type AlertKinds = { nightBefore: boolean; soon: boolean; now: boolean }

type Actions = { set: (patch: Partial<Prefs>) => void; reset: () => void }

const DEFAULTS: Prefs = {
  onboarded: false,
  home: null,
  zones: DEFAULT_ZONES,
  painted: null,
  carSize: 'sedan',
  rightSidePreferred: false,
  schoolHolidays: true,
  calendarEdits: {},
  expandRed: false,
  alerts: { nightBefore: true, soon: true, now: true },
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
