import type { LngLat } from '../../engine/geo.ts'
import type { SimEvent } from './bus.ts'
import type { Steer } from './path.ts'

/**
 * How sim.html (the controller tab) and the app tab (`/app/?sim`) talk: a BroadcastChannel, so same origin only, no
 * server, and it works on a Vercel preview. The app tab runs the simulated car; the controller sends it commands and
 * shows what it reports.
 */

export type Cmd =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'speed'; rate: number }
  | { type: 'mph'; mph: number }
  | { type: 'wrong' }
  | { type: 'detour' }
  | { type: 'stop' }
  | { type: 'skip' }
  | { type: 'walk' }
  | { type: 'follow' }
  | { type: 'steer'; steer: Steer }
  | { type: 'driveTo'; to: LngLat }

/** What the controller shows: sent by the app tab a few times a second. */
export type SimStatus = {
  scenario: string
  /** "Driving · car on the route · 420 of 1800 m · Tue 8:03:12 AM · 5x · 30 fps" */
  text: string
  playing: boolean
  rate: number
  pos: LngLat | null
  /** Bumped when the app's route changes; `route` is sent with each status. */
  routeKey: number
  route: LngLat[] | null
  /** The wrong turn, detour or hand-driven leg under way. */
  detour: LngLat[] | null
  fps: { avg: number | null; min: number | null }
}

export type ToApp = { kind: 'cmd'; id: number; scenario: string; cmd: Cmd } | { kind: 'sync' }
export type ToController =
  | { kind: 'hello'; scenario: string }
  | { kind: 'status'; status: SimStatus }
  | { kind: 'event'; scenario: string; event: SimEvent }
  | { kind: 'backlog'; scenario: string; events: SimEvent[] }
  | { kind: 'ack'; id: number }
  | { kind: 'note'; scenario: string; text: string }

export function openLink<In, Out>(onMsg: (m: In) => void) {
  const bc = new BroadcastChannel('dodger-sim')
  bc.onmessage = (e: MessageEvent<In>) => onMsg(e.data)
  return {
    send: (m: Out) => bc.postMessage(m),
    close: () => bc.close(),
  }
}
