import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CalendarEdits } from '../engine/calendar.ts'
import type { LngLat } from '../engine/geo.ts'
import type { PaintedCells } from '../engine/cells.ts'
import type { Trip } from '../engine/trip.ts'
import { DEFAULT_ZONES, type ZoneLimits } from '../engine/zones.ts'

export type Prefs = {
  onboarded: boolean
  /** Went through the car-first first run (Welcome), so Settings → Home opens home setup, not Welcome again. */
  welcomed: boolean
  home: LngLat | null
  zones: ZoneLimits
  /** Squares painted always OK or never, overriding walk time; null until you paint (the suggested ones apply). */
  paintedCells: PaintedCells | null
  calendarEdits: CalendarEdits
  /** Show the Red "Desperation" zone on the map and route. */
  expandRed: boolean
  /** Which move reminders to send, for every spot. */
  alerts: AlertKinds
  /** How a drive is shown: the 3D street (the default), or the map. Your last pick sticks. */
  driveView: 'map' | '3d'
  /** Send the sign photo from Save spot to Dodger, to check its block data. Off until the driver turns it on. */
  signPhotoShare: boolean
  /** Away from one day to another (trip mode): the car has to stay legal the whole time. null: no trip. */
  trip: Trip | null
}

export type AlertKinds = { nightBefore: boolean; soon: boolean; now: boolean }

type Actions = { set: (patch: Partial<Prefs>) => void; reset: () => void }

const DEFAULTS: Prefs = {
  onboarded: false,
  welcomed: false,
  home: null,
  zones: DEFAULT_ZONES,
  paintedCells: null,
  calendarEdits: {},
  expandRed: false,
  alerts: { nightBefore: true, soon: true, now: true },
  driveView: '3d',
  signPhotoShare: false,
  trip: null,
}

/** Preferences live in localStorage under "dodger.prefs". */
export const usePrefs = create<Prefs & Actions>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      set: (patch) => set(patch),
      reset: () => set(DEFAULTS),
    }),
    {
      name: 'dodger.prefs',
      version: 2,
      // v2: drives open in 3D, whatever the view was before.
      migrate: (old, v) => (v < 2 ? { ...(old as Prefs), driveView: '3d' } : old) as Prefs & Actions,
    },
  ),
)
