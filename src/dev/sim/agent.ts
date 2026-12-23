import type { LngLat } from '../../engine/geo.ts'
import type { Dataset } from '../../engine/types.ts'
import { zonesForWalk } from '../../engine/zones.ts'
import { useParking } from '../../store/parking.ts'
import { usePrefs } from '../../store/prefs.ts'
import { ensureArea, loadDataset } from '../../ui/dataset.ts'
import { homeHooks, setSimSink, SIM_KEY, type HomeState, type SimEvent, type SimSetup } from './bus.ts'
import {
  clockRate,
  installClock,
  realNow,
  realSetInterval,
  realSetTimeout,
  setClock,
  setRate,
  simNow,
} from './clock.ts'
import { cruise, pathTo, wrongTurn, type Steer } from './path.ts'

/**
 * The drive simulator's side inside the app (the app runs in a frame of sim.html with `?sim`). It stands in for GPS and
 * the clock, sets up the scenario sim.html asked for, logs what the app does, and lets sim.html drive. sim.html reaches
 * it as `frame.contentWindow.__dodgerSim`: same origin, so no relay and no dev server needed (it works on a Vercel
 * preview too).
 */

type Stored = {
  setup: SimSetup
  /** Set when sim.html loads a new scenario: wipe the app's spot and history and apply the setup. */
  fresh: boolean
  /** Sim time at a real time, so reloading the frame keeps the clock where it was. */
  anchor?: { sim: number; real: number }
}

export type SimApi = ReturnType<typeof makeApi>

const PRODUCTION_HOSTS = ['dodger.nyc', 'www.dodger.nyc']

export async function installSimAgent() {
  // Belt and braces: never take over a production page, whatever got built.
  if (PRODUCTION_HOSTS.includes(location.hostname)) return
  let stored: Stored | null = null
  try {
    stored = JSON.parse(localStorage.getItem(SIM_KEY) ?? 'null') as Stored | null
  } catch {
    stored = null
  }
  if (!stored?.setup) return
  const { setup } = stored
  const fresh = stored.fresh
  const startAt = fresh || !stored.anchor ? setup.at : stored.anchor.sim + (Date.now() - stored.anchor.real)
  installClock(startAt)
  const saveAnchor = () => {
    stored!.fresh = false
    stored!.anchor = { sim: simNow(), real: realNow() }
    localStorage.setItem(SIM_KEY, JSON.stringify(stored))
  }
  saveAnchor()
  realSetInterval(saveAnchor, 5_000)

  const api = makeApi(setup)
  ;(window as unknown as { __dodgerSim: SimApi }).__dodgerSim = api
  if (fresh) await applySetup(setup)
  api.log('loaded', { fresh, at: new Date(simNow()).toISOString() })
  if (fresh && setup.carSaved) void placeCar(api, setup)
  else api.markReady()
}

/** Start from nothing: no spot, no history, onboarded, with the scenario's home, walk and drive view. */
async function applySetup(setup: SimSetup) {
  for (const k of ['dodger.openDrive', 'dodger.movedAsk', 'dodger.lastSeen', 'dodger.accountSoftAsked'])
    localStorage.removeItem(k)
  localStorage.setItem('dodger.accountCohort', 'new')
  localStorage.setItem('dodger.firstUsedAt', String(setup.at))
  localStorage.setItem('dodger.geo', 'granted')
  if (setup.firstBuild) localStorage.removeItem('dodger.routeIntro')
  else localStorage.setItem('dodger.routeIntro', 'seen')
  usePrefs.getState().set({
    onboarded: true,
    welcomed: true,
    home: setup.home,
    zones: zonesForWalk(setup.walk),
    driveView: setup.view,
  })
  if (!useParking.persist.hasHydrated()) await useParking.persist.rehydrate()
  useParking.setState({ car: null, history: [] })
}

/** Save the car on the block nearest the scenario's car spot, once Home is up and those streets have loaded. */
async function placeCar(api: SimApi, setup: SimSetup) {
  void ensureArea([setup.car]).catch(() => {})
  const t0 = performance.now()
  while (performance.now() - t0 < 60_000) {
    await new Promise((r) => api.realTimeout(r, 400))
    const label = await homeHooks()
      ?.parkNear(setup.car)
      .catch(() => null)
    if (!label) continue
    const car = useParking.getState().car
    if (car) api.setPos(car.at, 0, null)
    api.log('car_saved', { place: label, ms: Math.round(performance.now() - t0) })
    api.markReady()
    return
  }
  api.log('error', { message: 'No block near the car spot loaded in 60 s; the car isn’t saved' })
  api.markReady()
}

function makeApi(setup: SimSetup) {
  // The clock patch scales long waits; the agent's own timers keep real time.
  const realTimeout = (fn: (v?: unknown) => void, ms: number) => realSetTimeout(fn, ms)
  const events: SimEvent[] = []
  const listeners = new Set<(e: SimEvent) => void>()
  const log = (type: string, data?: Record<string, unknown>) => {
    const e: SimEvent = { type, t: simNow(), real: realNow(), data }
    events.push(e)
    if (events.length > 2000) events.splice(0, 500)
    listeners.forEach((l) => l(e))
  }
  setSimSink(log)
  let ready = false

  // Errors and slow main-thread work.
  window.addEventListener('error', (e) => log('error', { message: e.message, at: `${e.filename}:${e.lineno}` }))
  window.addEventListener('unhandledrejection', (e) =>
    log('error', { message: String((e.reason as Error)?.message ?? e.reason) }),
  )
  const consoleError = console.error.bind(console)
  console.error = (...a: unknown[]) => {
    log('console_error', {
      message: a
        .map((x) => (x instanceof Error ? x.message : String(x)))
        .join(' ')
        .slice(0, 300),
    })
    consoleError(...a)
  }
  try {
    new PerformanceObserver((list) => {
      for (const en of list.getEntries()) if (en.duration >= 100) log('longtask', { ms: Math.round(en.duration) })
    }).observe({ type: 'longtask', buffered: true })
  } catch {
    // Safari has no long tasks.
  }

  // Frames per second, sampled each second: the 3D drive is the heaviest thing the app draws.
  let frames = 0
  let fps = 0
  const tick = () => {
    frames++
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  let lastFps = performance.now()
  realSetInterval(() => {
    const now = performance.now()
    fps = Math.round((frames * 1000) / (now - lastFps))
    frames = 0
    lastFps = now
  }, 1000)

  // GPS: the position sim.html sets, reported once a second of sim time, like a phone.
  type Watch = { ok: PositionCallback }
  const geo = navigator.geolocation
  let pos: GeolocationPosition | null = null
  const watchers = new Map<number, Watch>()
  let nextId = 1
  let lastEmit = 0
  const emit = () => {
    if (!pos) return
    pos = withTime(pos, simNow())
    lastEmit = simNow()
    watchers.forEach((w) => w.ok(pos!))
  }
  realSetInterval(() => simNow() - lastEmit >= 1000 && emit(), 50)
  if (geo) {
    geo.getCurrentPosition = (ok, err) => {
      realSetTimeout(() => {
        if (pos) ok(withTime(pos, simNow()))
        else err?.({ code: 2, message: 'No position from the simulator yet' } as GeolocationPositionError)
      }, 30)
    }
    geo.watchPosition = (ok) => {
      const id = nextId++
      watchers.set(id, { ok })
      if (pos) realSetTimeout(() => pos && ok(withTime(pos, simNow())), 0)
      return id
    }
    geo.clearWatch = (id) => void watchers.delete(id)
  }

  return {
    setup,
    events,
    log,
    realTimeout,
    listen(fn: (e: SimEvent) => void) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    markReady() {
      ready = true
      log('ready')
    },
    /** Where the phone is, how fast it's moving (m/s) and which way; null for no GPS fix. */
    setPos(p: LngLat | null, speed: number, heading: number | null) {
      pos = p ? toPosition(p, speed, heading) : null
    },
    now: simNow,
    rate: clockRate,
    setRate(k: number) {
      setRate(k)
      log('speed', { rate: clockRate() })
    },
    fps: () => fps,
    state(): {
      ready: boolean
      home: HomeState | null
      car: LngLat | null
      place: string | null
    } {
      const car = useParking.getState().car
      return { ready, home: homeHooks()?.state() ?? null, car: car?.at ?? null, place: car?.place ?? null }
    },
    find(mode: 'max' | 'quick' = setup.mode) {
      const home = homeHooks()
      if (!home) return false
      log('find', { mode })
      home.find(mode)
      return true
    },
    /** Tap Start driving on the route reveal, as a driver would; false while it isn't showing. */
    start() {
      const b = document.querySelector<HTMLButtonElement>('.reveal-card button.primary')
      if (!b || b.disabled) return false
      b.click()
      log('start')
      return true
    },
    /**
     * Skip ahead: the clock jumps `ms` and the next GPS fix comes at once. Stopped, that's sitting there that long, so
     * the app's own park detection decides (90 s stopped asks "Parked on…?").
     */
    skipWait(ms: number) {
      setClock(simNow() + ms)
      log('skip', { seconds: Math.round(ms / 1000) })
      emit()
    },
    /** Driving by hand: the rest of this street and the next block, steered at the corner. */
    async cruise(p: LngLat, heading: number | null, steer: Steer) {
      return cruise(await loadDataset(), p, heading, steer)
    },
    /** The shortest drive on the streets from `from` to `to`. */
    async pathTo(from: LngLat, to: LngLat) {
      const ds = await ensureArea([to]).catch(() => loadDataset())
      return pathTo(ds, from, to)
    },
    /** A wrong turn off `line` from `along` on the streets the app has loaded, about `lengthM` long. */
    async wrongTurn(line: LngLat[], along: number, lengthM: number): Promise<LngLat[] | null> {
      const ds: Dataset = await loadDataset()
      return wrongTurn(ds, line, along, lengthM)
    },
  }
}

function toPosition(p: LngLat, speed: number, heading: number | null): GeolocationPosition {
  const coords = {
    latitude: p[1],
    longitude: p[0],
    accuracy: 5,
    altitude: null,
    altitudeAccuracy: null,
    heading,
    speed,
  }
  return withTime({ coords: { ...coords, toJSON: () => coords } } as unknown as GeolocationPosition, simNow())
}

function withTime(p: GeolocationPosition, t: number): GeolocationPosition {
  return { coords: p.coords, timestamp: t, toJSON: () => ({ coords: p.coords, timestamp: t }) } as GeolocationPosition
}
