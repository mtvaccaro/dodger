import type { LngLat } from '../../engine/geo.ts'
import type { Route } from '../../engine/router.ts'
import type { HomeState } from './bus.ts'
import type { Cmd } from './link.ts'
import { cumulative, headingAt, nearestAlong, pointAt, type Steer } from './path.ts'

/**
 * The simulated car, run in the app tab (a background tab's timers slow down or stop, so the controller tab can't be the
 * one moving it). It follows the app's route like a driver following Dodger, takes wrong turns and detours on real
 * streets, stops where it's told, or is driven by hand. The controller sends it commands (`Cmd`).
 */

/** Speeds in m/s of sim time: driving (25 mph until the remote picks another), an easy walk. */
const MPH_MS = 0.44704
let DRIVE_MS = 25 * MPH_MS
const WALK_MS = 1.4

export type CarApi = {
  state: () => { ready: boolean; home: HomeState | null; car: LngLat | null; place: string | null }
  setPos: (p: LngLat | null, speed: number, heading: number | null) => void
  rate: () => number
  setRate: (k: number) => void
  now: () => number
  fps: () => number
  find: () => boolean
  start: () => boolean
  skipWait: (ms: number) => void
  wrongTurn: (line: LngLat[], along: number, lengthM: number) => Promise<LngLat[] | null>
  cruise: (p: LngLat, heading: number | null, steer: Steer) => Promise<{ path: LngLat[]; turned: boolean } | null>
  pathTo: (from: LngLat, to: LngLat) => Promise<LngLat[] | null>
  log: (type: string, data?: Record<string, unknown>) => void
  /** A short message for the controller's status line. */
  say: (text: string) => void
  /** setTimeout at real speed (the sim clock scales the app's own). */
  realTimeout: (fn: (v?: unknown) => void, ms: number) => void
}

type Mode = 'waiting' | 'route' | 'path' | 'stopped'
/** wrong: a wrong turn or detour; join: over to the route; walk: on foot; manual: driven by hand. */
type PathKind = 'wrong' | 'join' | 'walk' | 'manual'

export function createCar(api: CarApi) {
  const v = {
    pos: null as LngLat | null,
    heading: null as number | null,
    mode: 'waiting' as Mode,
    playing: false,
    /** The app's route being followed, and how far along it. */
    route: null as Route | null,
    cum: [] as number[],
    along: 0,
    /** A wrong turn, detour, walk or join being driven. */
    path: null as LngLat[] | null,
    pathCum: [] as number[],
    pathAlong: 0,
    pathKind: null as PathKind | null,
    /** The route when a wrong turn began: at its end, wait for the app to plan a new one. */
    leftRoute: null as Route | null,
    /** Driven by hand (or told to stop): the app's route is left alone until Follow the route. */
    manual: false,
    /** Driving by hand, block after block, until Stop; false for a drive to a tapped point. */
    cruising: false,
    /** Take the app's new route as soon as it comes (Wrong turn), or drive the whole detour first (Detour). */
    followNew: true,
    waitedS: 0,
  }
  const log = (message: string) => api.log('sim', { message })
  /** Tap Find a spot and Start driving for the driver (off: the driver taps them, as Matt does). */
  let autoTap = false
  let fpsSamples: number[] = []
  let routeKey = 0
  let lastRoute: Route | null = null
  /** The saved spot last seen, so a new one while parked moves the car there. */
  let lastCar: string | null = null

  function setPath(path: LngLat[], kind: PathKind) {
    v.path = path
    v.pathCum = cumulative(path)
    v.pathAlong = 0
    v.pathKind = kind
    v.mode = 'path'
  }

  function followRoute(route: Route) {
    const line = route.polyline
    v.route = route
    v.cum = cumulative(line)
    const near = v.pos ? nearestAlong(line, v.cum, v.pos) : { along: 0, off: 0 }
    v.along = near.along
    v.mode = 'route'
    // Far from the new route (it starts down the street): drive over to it first.
    if (v.pos && near.off > 25) setPath([v.pos, pointAt(line, v.cum, near.along)], 'join')
  }

  function pathDone(appRoute: Route | null) {
    const kind = v.pathKind
    v.path = null
    v.pathKind = null
    if (kind === 'walk') {
      v.mode = 'stopped'
      log('Walked away from the car')
      return
    }
    if (kind === 'join') {
      v.mode = 'route'
      return
    }
    if (kind === 'manual') {
      v.mode = 'stopped'
      if (v.cruising) void steer('straight')
      else log('Reached the tapped spot: the car stops')
      return
    }
    // A wrong turn: keep going on the new route if the app planned one, else wait for it.
    if (appRoute && appRoute !== v.leftRoute) {
      v.leftRoute = null
      followRoute(appRoute)
    } else {
      v.mode = 'stopped'
      v.waitedS = 0
    }
  }

  /** Advance by `dtReal` real seconds. */
  function tick(dtReal: number) {
    const st = api.state()
    const appRoute = st.home?.route ?? null
    if (appRoute !== lastRoute) {
      lastRoute = appRoute
      routeKey++
    }
    // Before the car moves, it sits where the app saved it.
    if (!v.playing && v.mode === 'waiting' && st.car) v.pos = st.car
    if (!v.pos) v.pos = st.car
    // The spot was saved somewhere else while the car is parked (My car is somewhere else on the route review): the
    // car is there now, as it would be for a driver who parked it there.
    const carKey = st.car?.join(',') ?? null
    if (carKey !== lastCar) {
      const was = lastCar
      lastCar = carKey
      if (was && st.car && (v.mode === 'waiting' || (v.mode === 'stopped' && !v.leftRoute)) && !v.path) {
        v.pos = st.car
        log('The spot was saved somewhere else: the car is there now')
      }
    }
    // The driver is saving a spot (Parked here, or "Parked on…?"): the car waits; Still driving drives on.
    const parking = !!st.home && st.home.parking !== 'none'
    const dt = v.playing && !parking ? dtReal * api.rate() : 0
    let speed = 0
    // The drive ended in the app (Save spot, End): the car stays where it is.
    if (v.mode === 'route' && v.route && !appRoute && st.home && !st.home.reveal) {
      v.mode = 'stopped'
      v.route = null
    }

    if (v.playing && v.mode === 'waiting' && !v.manual) {
      if (autoTap && st.home?.revealReady) api.start()
      if (appRoute) followRoute(appRoute)
    }
    if (v.mode === 'route' && !v.manual && appRoute && appRoute !== v.route) followRoute(appRoute)
    if (v.mode === 'route' && v.route && dt > 0) {
      const line = v.route.polyline
      const total = v.cum.at(-1) ?? 0
      v.along = Math.min(total, v.along + DRIVE_MS * dt)
      v.pos = pointAt(line, v.cum, v.along)
      v.heading = headingAt(line, v.cum, v.along)
      speed = DRIVE_MS
      if (v.along >= total) {
        v.mode = 'stopped'
        log('End of the route: the car stops here')
      }
    } else if (
      v.mode === 'path' &&
      v.pathKind === 'wrong' &&
      v.followNew &&
      appRoute &&
      v.leftRoute &&
      appRoute !== v.leftRoute
    ) {
      // A wrong turn: once the app has a new route, take it, as a driver following the app would.
      v.leftRoute = null
      followRoute(appRoute)
    } else if (v.mode === 'path' && v.path && dt > 0) {
      const total = v.pathCum.at(-1) ?? 0
      const s = v.pathKind === 'walk' ? WALK_MS : DRIVE_MS
      v.pathAlong = Math.min(total, v.pathAlong + s * dt)
      v.pos = pointAt(v.path, v.pathCum, v.pathAlong)
      v.heading = headingAt(v.path, v.pathCum, v.pathAlong)
      speed = s
      if (v.pathAlong >= total) pathDone(appRoute)
    } else if (v.mode === 'stopped' && v.leftRoute && v.playing) {
      // The end of a wrong turn: wait here for the new route, as a driver would, then follow it.
      v.waitedS += dt
      if (appRoute && (appRoute !== v.leftRoute || v.waitedS > 30)) {
        v.leftRoute = null
        followRoute(appRoute)
      }
    }
    api.setPos(v.pos, speed, v.heading)
    if (v.playing && speed > 0) fpsSamples.push(api.fps())
    if (fpsSamples.length > 3000) fpsSamples = fpsSamples.slice(-1500)
  }

  function play() {
    v.playing = true
    if (v.manual) return
    if (v.mode === 'stopped' && !v.leftRoute && v.route) v.mode = 'route'
    const h = api.state().home
    if (autoTap && !h?.route && !h?.reveal) {
      api.find()
      log('Play: Find a spot first')
    }
  }

  /** The scenario is set up: the car is ready to drive as soon as a drive starts in the app. */
  function begin(tap: boolean) {
    autoTap = tap
    play()
  }

  async function turnOff(lengthM: number, label: string, followNew: boolean) {
    if (!v.route || v.mode !== 'route') return api.say('Wrong turns start from a route being driven.')
    // The streets ahead may still be loading, or the next corner has no way off: try the corners after it for a while.
    let path: LngLat[] | null = null
    for (let i = 0; i < 8 && v.route && v.mode === 'route'; i++) {
      path = await api.wrongTurn(v.route.polyline, v.along, lengthM)
      if (path && path.length >= 2) break
      path = null
      await new Promise((r) => api.realTimeout(r, 750))
    }
    if (!path || !v.route || v.mode !== 'route') {
      log(`${label}: no corner to turn off at`)
      return api.say('No corner ahead to turn off at.')
    }
    v.leftRoute = v.route
    v.followNew = followNew
    setPath(path, 'wrong')
    v.playing = true
    log(`${label}: off the route at the next corner, ${Math.round(cumulative(path).at(-1)!)} m`)
  }

  /** Park detection only runs during a drive: say so when driving by hand without one. */
  function warnNoDrive() {
    if (!api.state().home?.route)
      api.say('No drive in the app, so it won’t notice parking: Find a spot and Start first.')
  }

  let steering = 0
  /** Drive on from here: the rest of this street, then the next block, turning at the corner as asked. */
  async function steer(s: Steer) {
    if (!v.pos) return
    if (!v.manual) warnNoDrive()
    const n = ++steering
    v.manual = true
    v.cruising = true
    v.playing = true
    const leg = await api.cruise(v.pos, v.heading, s)
    if (n !== steering || !v.cruising) return
    if (!leg || leg.path.length < 2) {
      v.mode = 'stopped'
      v.cruising = false
      return api.say('No street to drive on from here.')
    }
    if (s !== 'straight' && !leg.turned) api.say(`No ${s} turn at the next corner: going straight.`)
    setPath(leg.path, 'manual')
  }

  async function driveTo(to: LngLat) {
    if (!v.pos) return
    warnNoDrive()
    const n = ++steering
    v.manual = true
    v.cruising = false
    const path = await api.pathTo(v.pos, to)
    if (n !== steering) return
    if (!path) return api.say('No way to drive there on the streets loaded.')
    v.playing = true
    setPath(path, 'manual')
    log(`Driving to the tapped spot, ${Math.round(cumulative(path).at(-1)!)} m`)
  }

  function command(c: Cmd) {
    switch (c.type) {
      case 'play':
        return play()
      case 'pause':
        v.playing = false
        return
      case 'speed':
        return api.setRate(c.rate)
      case 'mph':
        DRIVE_MS = c.mph * MPH_MS
        return
      case 'wrong':
        return void turnOff(500, 'Wrong turn', true)
      case 'detour':
        return void turnOff(900, 'Detour', false)
      case 'stop':
        // Stopped for good: the app's park detection decides from here (or Skip 90 s).
        Object.assign(v, { mode: 'stopped', path: null, pathKind: null, leftRoute: null })
        Object.assign(v, { manual: true, cruising: false, playing: true })
        steering++
        log('Park here: the car stops')
        return
      case 'skip':
        if (v.mode !== 'stopped') api.say('Skipping 90 s while moving: the car jumps ahead with the clock.')
        return api.skipWait(90_000)
      case 'walk': {
        if (!v.pos) return
        // Off to the right of the car, 120 m, at walking pace.
        const h = (((v.heading ?? 0) + 90) * Math.PI) / 180
        const to: LngLat = [v.pos[0] + (Math.sin(h) * 120) / 84_300, v.pos[1] + (Math.cos(h) * 120) / 110_540]
        setPath([v.pos, to], 'walk')
        v.playing = true
        return
      }
      case 'follow': {
        const route = api.state().home?.route
        v.manual = false
        v.cruising = false
        steering++
        if (!route) return api.say('No route in the app: Find a spot or Play.')
        v.playing = true
        return followRoute(route)
      }
      case 'steer':
        return void steer(c.steer)
      case 'driveTo':
        return void driveTo(c.to)
    }
  }

  function statusText() {
    const st = api.state()
    const h = st.home
    let what: string
    if (!st.ready) what = 'Setting up the scenario…'
    else if (!h) what = 'Waiting for the app…'
    else if (h.parking === 'guess') what = 'The app asks “Parked on…?”'
    else if (h.parking === 'save') what = 'Save spot is open'
    else if (h.rerouting) what = 'Rerouting…'
    else if (h.offRoute) what = 'Off the route'
    else if (h.reveal && !h.revealReady) what = 'Building the route…'
    else if (h.reveal) what = v.playing ? 'Starting the drive…' : 'Route ready: Play (or Start in the app)'
    else if (h.route) what = 'Driving'
    else if (h.error) what = `App says: ${h.error}`
    else what = st.place ? `Parked: ${st.place}` : 'Ready: Play'
    const mode =
      v.mode === 'path'
        ? {
            wrong: 'off the route',
            join: 'joining the route',
            walk: 'walking',
            manual: v.cruising ? 'driven by hand' : 'driving to the tapped spot',
          }[v.pathKind ?? 'wrong']
        : v.mode === 'stopped'
          ? v.leftRoute
            ? 'waiting for a new route'
            : 'stopped'
          : v.mode === 'route'
            ? 'on the route'
            : 'at the car'
    const total = v.cum.at(-1) ?? 0
    const along = v.route ? ` · ${Math.round(v.along)} of ${Math.round(total)} m` : ''
    const clock = new Date(api.now()).toLocaleString('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    })
    return `${what} · car ${mode}${along} · ${clock} · ${api.rate()}x · ${api.fps()} fps`
  }

  return {
    tick,
    command,
    play,
    begin,
    status() {
      const route = api.state().home?.route ?? null
      return {
        text: statusText(),
        playing: v.playing,
        rate: api.rate(),
        pos: v.pos,
        routeKey,
        route: route?.polyline ?? null,
        detour: v.mode === 'path' && v.pathKind !== 'join' && !(v.pathKind === 'manual' && v.cruising) ? v.path : null,
        fps: {
          avg: fpsSamples.length ? Math.round(fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length) : null,
          min: fpsSamples.length ? Math.min(...fpsSamples) : null,
        },
      }
    },
  }
}
