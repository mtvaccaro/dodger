import { del, get, set } from 'idb-keyval'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { LngLat } from '../engine/geo.ts'
import type { Route } from '../engine/router.ts'
import type { Borough, RuleKind } from '../engine/types.ts'
import { idbStorage } from './idbStorage.ts'

export type ParkedCar = {
  id: string
  at: LngLat
  faceId: string
  /** Meters along the block-face's segment, for rules that cover only part of the curb. */
  alongM?: number
  /** "Union Street, 6th Avenue → 7th Avenue (right curb)" */
  place: string
  parkedAt: Date
  /** When the car becomes ticketable; null = nothing within the 45-day horizon. */
  deadline: Date | null
  deadlineKind: RuleKind | null
  walkMinutes: number
  runwayHours: number
  hasPhoto: boolean
  /** How good the spot was, out of 100 (shown out of 10). Missing on spots saved before scores existed. */
  score?: number
  /** Minutes from starting the drive to saving the spot; absent when parked without a drive. */
  searchMinutes?: number
  /** Reminders turned off for this spot. */
  alertsOff?: boolean
  /** The deadline (ISO) whose reminders were last added to the calendar, to spot a stale export. */
  calendarFor?: string
  /** The reminders (see reminderKey) the push server last confirmed it scheduled; absent if it hasn't. */
  pushFor?: string
  /** The street, for reminder text ("President Street gets swept…"). */
  street?: string
  /** When the sweep that sets the deadline ends, for "swept 9:00–10:30 AM". */
  sweepEnd?: Date | null
  /** Saved on a block side with no rules on file: no deadline because nothing is known, not because nothing applies. */
  noRules?: boolean
  /** Saved on a block in an area with no sweeping (markNoSweepAreas). */
  noSweep?: boolean
  /** The borough of its block, whose 311 suspensions apply. Absent on spots saved before boroughs: Brooklyn. */
  borough?: Borough
  /**
   * The best time to move before the move time (src/ui/moveWindow.ts), worked out on this phone and never synced.
   * `for` says what it was worked out for; no `start` means moving at the move time is as good.
   */
  bestMove?: SavedBestMove
}

/** ISO times, so the record survives storage and the wire as it is. */
export type SavedBestMove = { for: string; start?: string; end?: string; until?: string | null }

export type MoveRecord = ParkedCar & { leftAt: Date; ticket: boolean }

type State = {
  car: ParkedCar | null
  history: MoveRecord[]
  park: (car: ParkedCar, photo?: Blob) => Promise<void>
  updateCar: (patch: Partial<ParkedCar>) => void
  /**
   * The current car was somewhere else all along (My car is somewhere else): the same stay on another block. Same id
   * and parked time, no move in history. A new sign photo replaces the old one; without one, the old block's goes.
   */
  correct: (patch: Partial<ParkedCar>, photo?: Blob) => Promise<void>
  leave: (ticket: boolean) => void
}

/** The parked car and move history, in IndexedDB under "dodger.parking". */
export const useParking = create<State>()(
  persist(
    (setState, getState) => ({
      car: null,
      history: [],
      park: async (car, photo) => {
        if (photo) await set(`photo:${car.id}`, photo)
        // Saved a new spot without Moved the car first (Find a spot, drive, Save spot): the old car left when this
        // one was parked, ticket unknown, the way the server retires it for a signed-in phone.
        const old = getState().car
        const history =
          old && old.id !== car.id
            ? [
                ...getState().history,
                { ...old, leftAt: new Date(Math.max(+new Date(old.parkedAt), +new Date(car.parkedAt))), ticket: false },
              ]
            : getState().history
        setState({ car: { ...car, hasPhoto: !!photo }, history })
      },
      updateCar: (patch) => {
        const car = getState().car
        if (car) setState({ car: { ...car, ...patch } })
      },
      correct: async (patch, photo) => {
        const car = getState().car
        if (!car) return
        if (photo) await set(`photo:${car.id}`, photo)
        else if (car.hasPhoto) await del(`photo:${car.id}`)
        // Read again: the car may have changed while the photo was stored.
        const now = getState().car
        if (now?.id === car.id)
          setState({ car: { ...now, ...patch, id: car.id, parkedAt: car.parkedAt, hasPhoto: !!photo } })
      },
      leave: (ticket) => {
        const car = getState().car
        if (!car) return
        setState({ car: null, history: [...getState().history, { ...car, leftAt: new Date(), ticket }] })
        void del(PREBAKED_KEY)
      },
    }),
    {
      name: 'dodger.parking',
      version: 1,
      storage: idbStorage(),
      partialize: ({ car, history }) => ({ car, history }) as State,
    },
  ),
)

export const photoFor = (carId: string) => get<Blob>(`photo:${carId}`)

/** Routes computed when the car was parked, for the morning of the next move. */
export type Prebaked = { carId: string; startAt: Date; A: Route; B: Route }

const PREBAKED_KEY = 'dodger.prebaked'
export const savePrebaked = (p: Prebaked) => set(PREBAKED_KEY, p)
export const loadPrebaked = () => get<Prebaked>(PREBAKED_KEY)
