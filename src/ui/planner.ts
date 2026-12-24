import { MARK_AREAS } from '../engine/cells.ts'
import type { FindRequest } from './FindSpot.tsx'
import { CAR_CURB_M } from '../engine/car.ts'
import type { LngLat } from '../engine/geo.ts'
import { DEFAULT_ROUTE, type Route, type RouteParams } from '../engine/router.ts'
import type { Prefs } from '../store/prefs.ts'
import type { PlanRequest, PlanResponse, WarmRequest } from '../worker/protocol.ts'
import { ensureArea } from './dataset.ts'
import { simEvent } from '../dev/sim/bus.ts'

let worker: Worker | null = null
/** Plans someone is waiting for on screen, from the call until the route comes back. */
let foreground = 0
let onIdle: (() => void)[] = []
const idle = () => (foreground ? new Promise<void>((r) => onIdle.push(r)) : Promise.resolve())
const foregroundDone = () => {
  if (--foreground) return
  const go = onIdle
  onIdle = []
  for (const r of go) r()
}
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

/** Have the router load the streets around home and the car now, so the first Find a spot doesn't wait for them. */
export function warmRouter(points: LngLat[]) {
  if (points.length) getWorker().postMessage({ warm: points } satisfies WarmRequest)
}

/** `trip`: blocks that stay legal until `target`, the end of a trip (trip mode). */
export type RouteMode = 'max' | 'quick' | 'target' | 'trip'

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
  /** Nobody is waiting on screen (the pre-baked morning routes): goes to the router only when nothing else is. */
  background?: boolean
}

/** Route parameters for a mode: Max Runway, Quick (at least 24 h), a move-by target time, or a whole trip. */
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
  // A trip: only blocks that last the whole trip are worth the drive.
  if (input.mode === 'trip' && input.target)
    return {
      ...base,
      target: input.target,
      minRunwayHours: Math.max(
        DEFAULT_ROUTE.minRunwayHours,
        (input.target.getTime() - input.startAt.getTime()) / 3600_000,
      ),
    }
  return base
}

/** A planning failure whose message is written for the person using the app. */
export class PlanError extends Error {}

/** What to show when planning fails: a PlanError's own words, or `fallback` for anything unexpected. */
export function planErrorText(e: unknown, fallback: string): string {
  return e instanceof PlanError ? e.message : fallback
}

/** Plan a sweep off the main thread. */
export function plan(prefs: Prefs, input: PlanInput): Promise<Route> {
  const home = input.near ?? prefs.home
  if (!home) return Promise.reject(new PlanError('No home pin yet. Tap the gear to set your home.'))
  const req: PlanRequest = {
    id: nextId++,
    home,
    zones: prefs.zones,
    paintedCells: MARK_AREAS ? prefs.paintedCells : {},
    schoolHolidays: true,
    calendarEdits: prefs.calendarEdits,
    params: routeParams(prefs, input),
  }
  // The main thread needs the same streets the worker plans on, to draw the route and name its blocks.
  const t0 = performance.now()
  const bg = !!input.background
  if (!bg) foreground++
  const planned = ensureArea([home, req.params.start])
    .then(async () => {
      // The router plans one route at a time: a background plan waits until no route on screen is being planned.
      if (bg) while (foreground) await idle()
      return new Promise<Route>((resolve, reject) => {
        waiting.set(req.id, { resolve, reject })
        getWorker().postMessage(req)
      })
    })
    .finally(() => !bg && foregroundDone())
  if (__SIM__)
    planned.then(
      (r) =>
        simEvent('plan', { ms: Math.round(performance.now() - t0), stops: r.stops.length, m: Math.round(r.totalM) }),
      (e) => simEvent('plan_failed', { ms: Math.round(performance.now() - t0), error: String(e?.message ?? e) }),
    )
  return planned
}

/** What a one-tap start uses: park near home, longest stay, driving now. */
export const DEFAULT_FIND: FindRequest = { mode: 'max', target: null, startAt: null, near: null }
