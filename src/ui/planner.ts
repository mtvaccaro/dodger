import { MARK_AREAS } from '../engine/cells.ts'
import type { FindRequest } from './FindSpot.tsx'
import { CAR_CURB_M } from '../engine/car.ts'
import type { LngLat } from '../engine/geo.ts'
import { DEFAULT_ROUTE, type Route, type RouteParams } from '../engine/router.ts'
import type { Prefs } from '../store/prefs.ts'
import type { PlanRequest, PlanResponse } from '../worker/protocol.ts'

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (r: Route) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../worker/router.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<PlanResponse>) => {
      const w = waiting.get(e.data.id)
      if (!w) return
      waiting.delete(e.data.id)
      if ('error' in e.data) w.reject(new Error(e.data.error))
      else w.resolve(e.data.route)
    }
  }
  return worker
}

export type RouteMode = 'max' | 'quick' | 'target'

/** A drive is planned this many minutes at a time; "Extend the route" plans the next stretch. */
export const LOOP_MINUTES = 15
/** Average speed while searching, stops and lights included: about 10 mph. */
export const SEARCH_SPEED_MS = 4.5
const LOOP_M = LOOP_MINUTES * 60 * SEARCH_SPEED_MS

export type PlanInput = {
  start: LngLat
  startAt: Date
  mode: RouteMode
  target?: Date | null
  /** Where you'll walk to from the car; home when not given. */
  near?: LngLat | null
  skipFaces?: string[]
  /** Also offer metered curbs, for a short paid stop. */
  metered?: boolean
}

/** Route parameters for a mode: Max Runway, Quick (at least 24 h), or a move-by target time. */
export function routeParams(prefs: Prefs, input: PlanInput): RouteParams {
  const base: RouteParams = {
    ...DEFAULT_ROUTE,
    start: input.start,
    startAt: input.startAt,
    // Sized for a sedan until we ask for the car's make and model.
    carCurbM: CAR_CURB_M.sedan,
    includeRed: prefs.expandRed,
    skipFaces: input.skipFaces,
    maxRouteM: LOOP_M,
    includeMetered: !!input.metered,
  }
  if (input.mode === 'quick')
    return { ...base, minRunwayHours: 24, target: new Date(input.startAt.getTime() + 24 * 3600_000) }
  if (input.mode === 'target' && input.target) return { ...base, target: input.target }
  return base
}

/** Plan a sweep off the main thread. */
export function plan(prefs: Prefs, input: PlanInput): Promise<Route> {
  if (!prefs.home) return Promise.reject(new Error('Set a home pin first'))
  const req: PlanRequest = {
    id: nextId++,
    home: input.near ?? prefs.home,
    zones: prefs.zones,
    paintedCells: MARK_AREAS ? prefs.paintedCells : {},
    schoolHolidays: true,
    calendarEdits: prefs.calendarEdits,
    params: routeParams(prefs, input),
  }
  return new Promise((resolve, reject) => {
    waiting.set(req.id, { resolve, reject })
    getWorker().postMessage(req)
  })
}

/** Current GPS position, or null after a few seconds or if unavailable. */
export function currentPosition(timeoutMs = 5000): Promise<LngLat | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null)
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.longitude, p.coords.latitude]),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30_000 },
    ),
  )
}

/** What a one-tap start uses: park near home, longest stay, driving now. */
export const DEFAULT_FIND: FindRequest = { mode: 'max', target: null, startAt: null, near: null }
