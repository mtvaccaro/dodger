import type { LngLat } from '../../engine/geo.ts'
import type { Route } from '../../engine/router.ts'

/**
 * The drive simulator's link into the app (sim.html; agent.ts runs inside the app). App code reports what it does with
 * `if (__SIM__) simEvent(...)` and Home offers a few controls (`setHomeHooks`); with `__SIM__` false (production) both
 * compile away. Outside the simulator nobody listens, so a report goes nowhere.
 */

/** What Home lets the simulator do and see. */
export type HomeHooks = {
  /** Find a spot, as if tapped, for this kind of route. */
  find: (mode: 'max' | 'quick') => void
  /** Save the car on the block side with signs nearest to `p`; null while no block near it has loaded. */
  parkNear: (p: LngLat) => Promise<string | null>
  state: () => HomeState
}

export type HomeState = {
  /** The drive's route; a new object after each reroute or extension. */
  route: Route | null
  /** The route reveal is showing; `revealReady` once its route is planned. */
  reveal: boolean
  revealReady: boolean
  offRoute: boolean
  rerouting: boolean
  /** Driven to the end of the route without parking. */
  ended: boolean
  /** Save spot is open: `guess` when Dodger noticed the park itself ("Parked on X?"). */
  parking: 'none' | 'guess' | 'save'
  busy: boolean
  error: string | null
}

/** Where sim.html leaves the scenario for the app to pick up (and the app keeps its clock). */
export const SIM_KEY = 'dodger.sim'

/** What sim.html asks for: written to localStorage before it opens the app tab. */
export type SimSetup = {
  /** Which scenario: a new one each time the controller loads one, so a stale app tab knows to reload. */
  id: string
  car: LngLat
  home: LngLat
  walk: 5 | 10 | 15
  mode: 'max' | 'quick'
  view: 'map' | '3d'
  /** The clock at load, in ms since the epoch. */
  at: number
  /** Save the car at `car` before the drive (the usual flow); otherwise the drive starts wherever the GPS is. */
  carSaved: boolean
  /** The first route build, the long one that explains itself. */
  firstBuild: boolean
  /** Tap Find a spot and Start driving by itself; otherwise the driver taps them and the car drives once the drive starts. */
  autoTap: boolean
}

export type SimEvent = { type: string; t: number; real: number; data?: Record<string, unknown> }

type Sink = (type: string, data?: Record<string, unknown>) => void
const g = globalThis as { __dodgerSimSink?: Sink; __dodgerSimHome?: HomeHooks }

// Nothing here runs on import, so a production build drops all of it.
export function setHomeHooks(h: HomeHooks) {
  g.__dodgerSimHome = h
}
export const homeHooks = () => g.__dodgerSimHome

export function simEvent(type: string, data?: Record<string, unknown>) {
  try {
    g.__dodgerSimSink?.(type, data)
  } catch {
    // The simulator must never take the app down.
  }
}

/** In the simulator's app tab: analytics stay out of Mixpanel. */
export const simActive = () => !!g.__dodgerSimSink

export function setSimSink(sink: Sink) {
  g.__dodgerSimSink = sink
}
