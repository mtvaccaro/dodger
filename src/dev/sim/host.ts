import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { LngLat } from '../../engine/geo.ts'
import type { Route } from '../../engine/router.ts'
import { searchOnline } from '../../ui/geocode.ts'
import type { SimApi } from './agent.ts'
import { SIM_KEY, type SimEvent, type SimSetup } from './bus.ts'
import { cumulative, headingAt, nearestAlong, pointAt, type Steer } from './path.ts'
import { PRESETS, type Preset } from './presets.ts'

/**
 * The drive simulator (sim.html): runs the real app in a frame, from any car spot to any home, at any time, and drives
 * it. See agent.ts for the app's side. Dev server, Vercel previews and DODGER_SIM=1 builds only.
 */
maplibregl.setWorkerUrl(maplibreWorkerUrl)

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const frame = $<HTMLIFrameElement>('frame')
const statusEl = $('status')
const NYC = { minLng: -74.26, minLat: 40.49, maxLng: -73.69, maxLat: 40.92 }
/** Speeds in m/s of sim time: about 15 mph driving, an easy walk. */
const DRIVE_MS = 6.7
const WALK_MS = 1.4

// --- Setup, kept between visits ------------------------------------------------------------------------------------

const HOST_KEY = 'dodger.simHost'
type HostSaved = { setup: SimSetup; presets: Preset[]; preset: string }
const saved: HostSaved = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(HOST_KEY) ?? 'null') as HostSaved | null
    if (v?.setup) return v
  } catch {
    // Start over.
  }
  const p = PRESETS[0]
  return {
    setup: {
      car: p.car,
      home: p.home,
      walk: 5,
      mode: 'max',
      view: '3d',
      at: nyToEpoch('2027-01-05T08:00'),
      carSaved: true,
      firstBuild: false,
    },
    presets: [],
    preset: p.name,
  }
})()
const persist = () => localStorage.setItem(HOST_KEY, JSON.stringify(saved))
const setup = saved.setup

const allPresets = () => [...PRESETS, ...saved.presets]
function renderPresets() {
  const sel = $<HTMLSelectElement>('preset')
  sel.innerHTML = ''
  for (const p of allPresets()) {
    const o = document.createElement('option')
    o.value = o.textContent = p.name
    sel.append(o)
  }
  sel.value = saved.preset
  $<HTMLButtonElement>('delPreset').disabled = !saved.presets.some((p) => p.name === saved.preset)
}
$<HTMLSelectElement>('preset').addEventListener('change', (e) => {
  const p = allPresets().find((x) => x.name === (e.target as HTMLSelectElement).value)
  if (!p) return
  saved.preset = p.name
  setup.car = p.car
  setup.home = p.home
  renderSetup()
  fitTo([p.car, p.home])
})
$('savePreset').addEventListener('click', () => {
  const name = prompt('Name this preset', '')?.trim()
  if (!name) return
  saved.presets = saved.presets.filter((p) => p.name !== name)
  saved.presets.push({ name, car: setup.car, home: setup.home })
  saved.preset = name
  renderSetup()
})
$('delPreset').addEventListener('click', () => {
  saved.presets = saved.presets.filter((p) => p.name !== saved.preset)
  saved.preset = PRESETS[0].name
  renderSetup()
})

const fmt = (p: LngLat) => `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`
function renderSetup() {
  renderPresets()
  $('carAt').textContent = `Car: ${fmt(setup.car)}`
  $('homeAt').textContent = `Home: ${fmt(setup.home)}`
  $<HTMLSelectElement>('walk').value = String(setup.walk)
  $<HTMLSelectElement>('mode').value = setup.mode
  $<HTMLSelectElement>('view').value = setup.view
  $<HTMLInputElement>('when').value = epochToNy(setup.at)
  $<HTMLInputElement>('carSaved').checked = setup.carSaved
  $<HTMLInputElement>('firstBuild').checked = setup.firstBuild
  carMarker.setLngLat(setup.car)
  homeMarker.setLngLat(setup.home)
  persist()
}
for (const id of ['walk', 'mode', 'view', 'when', 'carSaved', 'firstBuild'] as const)
  $(id).addEventListener('change', () => {
    setup.walk = Number($<HTMLSelectElement>('walk').value) as 5 | 10 | 15
    setup.mode = $<HTMLSelectElement>('mode').value as 'max' | 'quick'
    setup.view = $<HTMLSelectElement>('view').value as '3d' | 'map'
    const when = $<HTMLInputElement>('when').value
    if (when) setup.at = nyToEpoch(when)
    setup.carSaved = $<HTMLInputElement>('carSaved').checked
    setup.firstBuild = $<HTMLInputElement>('firstBuild').checked
    renderSetup()
  })
$('nowBtn').addEventListener('click', () => {
  setup.at = Date.now()
  renderSetup()
})

// --- Search and picking on the map ---------------------------------------------------------------------------------

let picking: 'car' | 'home' | null = null
function setPicking(which: 'car' | 'home' | null) {
  picking = which
  $('carPick').classList.toggle('on', which === 'car')
  $('homePick').classList.toggle('on', which === 'home')
  if (which) say(`Tap the map to put the ${which === 'car' ? 'car' : 'home'} there.`)
}
$('carPick').addEventListener('click', () => setPicking(picking === 'car' ? null : 'car'))
$('homePick').addEventListener('click', () => setPicking(picking === 'home' ? null : 'home'))

let searchCtl: AbortController | null = null
for (const which of ['car', 'home'] as const) {
  const input = $<HTMLInputElement>(`${which}Search`)
  let timer = 0
  input.addEventListener('input', () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => void search(which, input.value), 300)
  })
}
async function search(which: 'car' | 'home', q: string) {
  const list = $('results')
  list.innerHTML = ''
  if (q.trim().length < 3) return
  searchCtl?.abort()
  searchCtl = new AbortController()
  try {
    const places = await searchOnline(q, NYC, searchCtl.signal)
    for (const p of places) {
      const li = document.createElement('li')
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = `${which === 'car' ? 'Car' : 'Home'}: ${p.title}${p.subtitle ? `, ${p.subtitle}` : ''}`
      b.addEventListener('click', () => {
        setup[which] = p.at
        list.innerHTML = ''
        $<HTMLInputElement>(`${which}Search`).value = p.title
        renderSetup()
        fitTo([setup.car, setup.home])
      })
      li.append(b)
      list.append(li)
    }
    if (!places.length) list.innerHTML = '<li class="muted">Nothing found in NYC.</li>'
  } catch (e) {
    if ((e as Error).name !== 'AbortError') list.innerHTML = '<li class="muted">Search didn’t answer.</li>'
  }
}

// --- Map -----------------------------------------------------------------------------------------------------------

const mapEl = $('map')
const map = new maplibregl.Map({
  container: mapEl,
  style: 'https://tiles.openfreemap.org/styles/dark',
  center: setup.car,
  zoom: 14.5,
})
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
const glyph = (g: string) => {
  const el = document.createElement('div')
  el.className = 'marker'
  el.textContent = g
  return el
}
const carMarker = new maplibregl.Marker({ element: glyph('🚗') }).setLngLat(setup.car).addTo(map)
const homeMarker = new maplibregl.Marker({ element: glyph('⌂') }).setLngLat(setup.home).addTo(map)
const vehicleEl = document.createElement('div')
vehicleEl.className = 'vehicle'
const vehicleMarker = new maplibregl.Marker({ element: vehicleEl })
map.on('click', (e) => {
  // Not picking a spot: drive there.
  if (!picking) return void driveTo([e.lngLat.lng, e.lngLat.lat])
  setup[picking] = [e.lngLat.lng, e.lngLat.lat]
  setPicking(null)
  renderSetup()
  say('Load in app to use it.')
})
let mapReady = false
map.on('load', () => {
  mapReady = true
  map.addSource('route', { type: 'geojson', data: empty() })
  map.addSource('detour', { type: 'geojson', data: empty() })
  map.addLayer({
    id: 'route',
    type: 'line',
    source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#38bdf8', 'line-width': 5, 'line-opacity': 0.85 },
  })
  map.addLayer({
    id: 'detour',
    type: 'line',
    source: 'detour',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#f87171', 'line-width': 4, 'line-dasharray': [1.5, 1.5] },
  })
  // Draw whatever came in before the map was ready.
  shownRoute = null
  if (vehicle.path && vehicle.pathKind !== 'join') drawLine('detour', vehicle.path)
})
function empty(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] }
}
function drawLine(id: 'route' | 'detour', line: LngLat[] | null) {
  if (!mapReady) return
  const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined
  src?.setData(
    line && line.length > 1
      ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }
      : empty(),
  )
}
function fitTo(points: LngLat[]) {
  const b = new maplibregl.LngLatBounds()
  points.forEach((p) => b.extend(p))
  map.fitBounds(b, { padding: 60, maxZoom: 16, duration: 400 })
}
// The map sits in its own column on a wide screen and inside Setup on a phone.
const wide = matchMedia('(min-width: 900px)')
const placeMap = () => {
  ;(wide.matches ? $('mapCol') : $('mapSlot')).append(mapEl)
  map.resize()
}
wide.addEventListener('change', placeMap)
placeMap()
const fold = (collapsed: boolean) => {
  document.body.classList.toggle('collapsed', collapsed)
  $('sheetToggle').textContent = collapsed ? 'More' : 'Hide'
}
$('sheetToggle').addEventListener('click', () => fold(!document.body.classList.contains('collapsed')))

// --- The app in the frame ------------------------------------------------------------------------------------------

let app: SimApi | null = null
let unlisten: (() => void) | null = null
const events: SimEvent[] = []

$('load').addEventListener('click', () => {
  loadApp()
  // On a phone, out of the way of the app; More opens the controls again.
  if (!wide.matches) fold(true)
})
function loadApp() {
  localStorage.setItem(SIM_KEY, JSON.stringify({ setup, fresh: true }))
  app = null
  unlisten?.()
  events.length = 0
  resetVehicle()
  frame.src = `${import.meta.env.BASE_URL}?sim=1&geo=granted&t=${Date.now()}`
  say('Loading the app…')
  fitTo([setup.car, setup.home])
}
frame.addEventListener('load', () => {
  const t0 = performance.now()
  const connect = () => {
    const api = (frame.contentWindow as unknown as { __dodgerSim?: SimApi } | null)?.__dodgerSim
    if (!api) {
      if (performance.now() - t0 < 20_000) setTimeout(connect, 100)
      else say('The app didn’t start the simulator. Is this a dev or preview build?')
      return
    }
    app = api
    events.push(...api.events)
    unlisten = api.listen((e) => {
      events.push(e)
      onAppEvent(e)
    })
    api.setRate(Number($<HTMLSelectElement>('speed').value))
    if (!vehicle.pos) vehicle.pos = api.setup.carSaved ? null : api.setup.car
    renderLog()
  }
  connect()
})

// --- The simulated car ---------------------------------------------------------------------------------------------

type Mode = 'waiting' | 'route' | 'path' | 'stopped'
/** wrong: a wrong turn or detour; join: over to the route; walk: on foot; manual: driven by hand. */
type PathKind = 'wrong' | 'join' | 'walk' | 'manual'
const vehicle: {
  pos: LngLat | null
  heading: number | null
  mode: Mode
  playing: boolean
  /** The app's route being followed, and how far along it. */
  route: Route | null
  cum: number[]
  along: number
  /** A wrong turn, detour, walk or join being driven. */
  path: LngLat[] | null
  pathCum: number[]
  pathAlong: number
  pathKind: PathKind | null
  /** The route when a wrong turn began: at its end, wait for the app to plan a new one. */
  leftRoute: Route | null
  /** Driven by hand (◀ ▲ ▶, a map tap): the app's route is left alone until Follow the route. */
  manual: boolean
  /** Driving by hand, block after block, until Stop; false for a drive to a tapped point. */
  cruising: boolean
  /** Take the app's new route as soon as it comes (Wrong turn), or drive the whole detour first (Detour). */
  followNew: boolean
  waitedS: number
} = {
  pos: null,
  heading: null,
  mode: 'waiting',
  playing: false,
  route: null,
  cum: [],
  along: 0,
  path: null,
  pathCum: [],
  pathAlong: 0,
  pathKind: null,
  leftRoute: null,
  manual: false,
  cruising: false,
  followNew: true,
  waitedS: 0,
}
function resetVehicle() {
  Object.assign(vehicle, {
    pos: null,
    heading: null,
    mode: 'waiting',
    playing: false,
    route: null,
    path: null,
    pathKind: null,
    leftRoute: null,
    manual: false,
    cruising: false,
  })
  renderSteer(null)
  drawLine('detour', null)
  renderPlay()
}
function setPath(path: LngLat[], kind: PathKind) {
  vehicle.path = path
  vehicle.pathCum = cumulative(path)
  vehicle.pathAlong = 0
  vehicle.pathKind = kind
  vehicle.mode = 'path'
  drawLine('detour', kind === 'join' || (kind === 'manual' && vehicle.cruising) ? null : path)
}

let lastTick = performance.now()
let fpsSamples: number[] = []
setInterval(tick, 100)
function tick() {
  const now = performance.now()
  const dtReal = (now - lastTick) / 1000
  lastTick = now
  if (!app) return
  const st = app.state()
  const appRoute = st.home?.route ?? null
  // Before the car moves, it sits where the app saved it.
  if (!vehicle.playing && vehicle.mode === 'waiting' && st.car) vehicle.pos = st.car
  if (!vehicle.pos) vehicle.pos = st.car
  const dt = vehicle.playing ? dtReal * app.rate() : 0
  let speed = 0

  if (vehicle.playing && vehicle.mode === 'waiting' && !vehicle.manual) {
    if (st.home?.revealReady && $<HTMLInputElement>('autoStart').checked) app.start()
    if (appRoute) followRoute(appRoute)
  }
  if (vehicle.mode === 'route' && !vehicle.manual && appRoute && appRoute !== vehicle.route) followRoute(appRoute)
  if (vehicle.mode === 'route' && vehicle.route && dt > 0) {
    const line = vehicle.route.polyline
    const total = vehicle.cum.at(-1) ?? 0
    vehicle.along = Math.min(total, vehicle.along + DRIVE_MS * dt)
    vehicle.pos = pointAt(line, vehicle.cum, vehicle.along)
    vehicle.heading = headingAt(line, vehicle.cum, vehicle.along)
    speed = DRIVE_MS
    if (vehicle.along >= total) {
      vehicle.mode = 'stopped'
      log('End of the route: the car stops here')
    }
  } else if (
    vehicle.mode === 'path' &&
    vehicle.pathKind === 'wrong' &&
    vehicle.followNew &&
    appRoute &&
    vehicle.leftRoute &&
    appRoute !== vehicle.leftRoute
  ) {
    // A wrong turn: once the app has a new route, take it, as a driver following the app would.
    vehicle.leftRoute = null
    drawLine('detour', null)
    followRoute(appRoute)
  } else if (vehicle.mode === 'path' && vehicle.path && dt > 0) {
    const total = vehicle.pathCum.at(-1) ?? 0
    const v = vehicle.pathKind === 'walk' ? WALK_MS : DRIVE_MS
    vehicle.pathAlong = Math.min(total, vehicle.pathAlong + v * dt)
    vehicle.pos = pointAt(vehicle.path, vehicle.pathCum, vehicle.pathAlong)
    vehicle.heading = headingAt(vehicle.path, vehicle.pathCum, vehicle.pathAlong)
    speed = v
    if (vehicle.pathAlong >= total) pathDone(appRoute)
  } else if (vehicle.mode === 'stopped' && vehicle.leftRoute && vehicle.playing) {
    // The end of a wrong turn: wait here for the new route, as a driver would, then follow it.
    vehicle.waitedS += dt
    if (appRoute && (appRoute !== vehicle.leftRoute || vehicle.waitedS > 30)) {
      vehicle.leftRoute = null
      drawLine('detour', null)
      followRoute(appRoute)
    }
  }
  app.setPos(vehicle.pos, speed, vehicle.heading)
  if (vehicle.pos) {
    vehicleMarker.setLngLat(vehicle.pos)
    if (!vehicleEl.isConnected) vehicleMarker.addTo(map)
    // Keep the car in view while it drives, unless a pick is under way.
    const px = map.project(vehicle.pos)
    const { clientWidth: w, clientHeight: h } = map.getContainer()
    if (speed > 0 && !picking && w > 0 && (px.x < w * 0.15 || px.x > w * 0.85 || px.y < h * 0.15 || px.y > h * 0.85))
      map.easeTo({ center: vehicle.pos, duration: 600 })
  }
  if (appRoute !== shownRoute) {
    shownRoute = appRoute
    drawLine('route', appRoute?.polyline ?? null)
  }
  if (vehicle.playing && speed > 0) fpsSamples.push(app.fps())
  if (fpsSamples.length > 3000) fpsSamples = fpsSamples.slice(-1500)
  renderStatus(st)
}
let shownRoute: Route | null = null

function followRoute(route: Route) {
  const line = route.polyline
  vehicle.route = route
  vehicle.cum = cumulative(line)
  const near = vehicle.pos ? nearestAlong(line, vehicle.cum, vehicle.pos) : { along: 0, off: 0 }
  vehicle.along = near.along
  vehicle.mode = 'route'
  // Far from the new route (it starts down the street): drive over to it first.
  if (vehicle.pos && near.off > 25) setPath([vehicle.pos, pointAt(line, vehicle.cum, near.along)], 'join')
}

function pathDone(appRoute: Route | null) {
  const kind = vehicle.pathKind
  vehicle.path = null
  vehicle.pathKind = null
  if (kind === 'walk') {
    vehicle.mode = 'stopped'
    log('Walked away from the car')
    return
  }
  if (kind === 'join') {
    vehicle.mode = 'route'
    return
  }
  if (kind === 'manual') {
    vehicle.mode = 'stopped'
    if (vehicle.cruising) void steer(pendingSteer)
    else log('Reached the tapped spot: the car stops')
    return
  }
  // A wrong turn: keep going on the new route if the app planned one, else wait for it.
  if (appRoute && appRoute !== vehicle.leftRoute) {
    vehicle.leftRoute = null
    drawLine('detour', null)
    followRoute(appRoute)
  } else {
    vehicle.mode = 'stopped'
    vehicle.waitedS = 0
  }
}

// --- Controls ------------------------------------------------------------------------------------------------------

$('find').addEventListener('click', () => {
  if (!app?.find()) say('The app isn’t ready yet.')
})
$('start').addEventListener('click', () => {
  if (!app?.start()) say('No route reveal to start. Find a spot first.')
})
$('play').addEventListener('click', () => {
  if (!app) return
  vehicle.playing = !vehicle.playing
  if (vehicle.manual) return renderPlay()
  if (vehicle.playing && vehicle.mode === 'stopped' && !vehicle.leftRoute && vehicle.route) vehicle.mode = 'route'
  if (vehicle.playing && !app.state().home?.route && !app.state().home?.reveal) {
    app.find()
    log('Play: Find a spot first')
  }
  renderPlay()
})
function renderPlay() {
  $('play').textContent = vehicle.playing ? 'Pause' : 'Play'
}
$<HTMLSelectElement>('speed').addEventListener('change', (e) =>
  app?.setRate(Number((e.target as HTMLSelectElement).value)),
)
$<HTMLInputElement>('scrub').addEventListener('input', (e) => {
  if (!vehicle.route) return
  const total = vehicle.cum.at(-1) ?? 0
  vehicle.along = (Number((e.target as HTMLInputElement).value) / 1000) * total
  vehicle.pos = pointAt(vehicle.route.polyline, vehicle.cum, vehicle.along)
  vehicle.heading = headingAt(vehicle.route.polyline, vehicle.cum, vehicle.along)
  if (vehicle.mode !== 'route') vehicle.mode = 'route'
})
const turnOff = async (lengthM: number, label: string, followNew: boolean) => {
  if (!app || !vehicle.route || vehicle.mode !== 'route') return say('Wrong turns start from a route being driven.')
  const path = await app.wrongTurn(vehicle.route.polyline, vehicle.along, lengthM)
  if (!path || path.length < 2) return say('No corner ahead to turn off at.')
  vehicle.leftRoute = vehicle.route
  vehicle.followNew = followNew
  setPath(path, 'wrong')
  if (!vehicle.playing) vehicle.playing = true
  renderPlay()
  log(`${label}: off the route at the next corner, ${Math.round(cumulative(path).at(-1)!)} m`)
}
$('wrong').addEventListener('click', () => void turnOff(500, 'Wrong turn', true))
$('detour').addEventListener('click', () => void turnOff(900, 'Detour', false))
$('park').addEventListener('click', () => {
  // Stopped for good: the app's park detection decides from here (or Skip 90 s).
  vehicle.mode = 'stopped'
  vehicle.path = null
  vehicle.pathKind = null
  vehicle.leftRoute = null
  vehicle.manual = true
  vehicle.cruising = false
  vehicle.playing = true
  renderPlay()
  renderSteer(null)
  log('Stop: the car stops here')
})
$('skip').addEventListener('click', () => {
  if (!app) return
  if (vehicle.mode !== 'stopped') say('Skipping 90 s while moving: the car jumps ahead with the clock.')
  app.skipWait(90_000)
})

// Driving by hand.
let pendingSteer: Steer = 'straight'
let steering = 0
function renderSteer(s: Steer | null) {
  $('left').classList.toggle('steer', s === 'left')
  $('right').classList.toggle('steer', s === 'right')
  $('ahead').classList.toggle('steer', s === 'straight' && vehicle.cruising)
}
/** Drive on from here: the rest of this street, then the next block, turning at the corner as asked. */
/** Park detection only runs during a drive: say so when driving by hand without one. */
function warnNoDrive() {
  if (app && !app.state().home?.route)
    say('No drive in the app, so it won’t notice parking: Find a spot and Start first.')
}
async function steer(s: Steer) {
  if (!app || !vehicle.pos) return
  if (!vehicle.manual) warnNoDrive()
  const n = ++steering
  vehicle.manual = true
  vehicle.cruising = true
  vehicle.playing = true
  renderPlay()
  const leg = await app.cruise(vehicle.pos, vehicle.heading, s)
  if (n !== steering || !vehicle.cruising) return
  if (!leg || leg.path.length < 2) {
    vehicle.mode = 'stopped'
    vehicle.cruising = false
    renderSteer(null)
    return say('No street to drive on from here.')
  }
  if (s !== 'straight' && !leg.turned) say(`No ${s} turn at the next corner: going straight.`)
  // A turn is used up at its corner; until then the next leg keeps it.
  pendingSteer = 'straight'
  setPath(leg.path, 'manual')
  renderSteer(s === 'straight' ? 'straight' : null)
}
async function driveTo(to: LngLat) {
  if (!app || !vehicle.pos) return
  warnNoDrive()
  const n = ++steering
  vehicle.manual = true
  vehicle.cruising = false
  const path = await app.pathTo(vehicle.pos, to)
  if (n !== steering) return
  if (!path) return say('No way to drive there on the streets loaded.')
  vehicle.playing = true
  renderPlay()
  renderSteer(null)
  setPath(path, 'manual')
  log(`Driving to the tapped spot, ${Math.round(cumulative(path).at(-1)!)} m`)
}
$('ahead').addEventListener('click', () => void steer('straight'))
$('left').addEventListener('click', () => void steer('left'))
$('right').addEventListener('click', () => void steer('right'))
$('follow').addEventListener('click', () => {
  const route = app?.state().home?.route
  vehicle.manual = false
  vehicle.cruising = false
  steering++
  renderSteer(null)
  if (!route) return say('No route in the app: Find a spot or Play.')
  vehicle.playing = true
  renderPlay()
  followRoute(route)
})
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).closest('input, select, textarea')) return
  const keys: Record<string, () => void> = {
    ArrowUp: () => void steer('straight'),
    ArrowLeft: () => void steer('left'),
    ArrowRight: () => void steer('right'),
    ArrowDown: () => $('park').click(),
    ' ': () => $('play').click(),
  }
  const k = keys[e.key]
  if (!k) return
  e.preventDefault()
  k()
})
$('walkAway').addEventListener('click', () => {
  if (!vehicle.pos) return
  // Off to the right of the car, 120 m, at walking pace.
  const h = (((vehicle.heading ?? 0) + 90) * Math.PI) / 180
  const to: LngLat = [vehicle.pos[0] + (Math.sin(h) * 120) / 84_300, vehicle.pos[1] + (Math.cos(h) * 120) / 110_540]
  setPath([vehicle.pos, to], 'walk')
  vehicle.playing = true
  renderPlay()
})
$('toCar').addEventListener('click', () => {
  const car = app?.state().car
  if (!car) return
  resetVehicle()
  vehicle.pos = car
})

// --- What happened -------------------------------------------------------------------------------------------------

function log(message: string) {
  app?.log('sim', { message })
}
/** A message from a control: shown over the running status for a few seconds. */
let note: { text: string; until: number } | null = null
function say(text: string) {
  note = { text, until: performance.now() + 4000 }
  statusEl.textContent = text
}
function renderStatus(st: ReturnType<SimApi['state']>) {
  const h = st.home
  const parts: string[] = []
  if (!st.ready) parts.push('Setting up the scenario…')
  else if (!h) parts.push('Waiting for the app…')
  else if (h.parking === 'guess') parts.push('The app asks “Parked on…?”')
  else if (h.parking === 'save') parts.push('Save spot is open')
  else if (h.rerouting) parts.push('Rerouting…')
  else if (h.offRoute) parts.push('Off the route')
  else if (h.reveal && !h.revealReady) parts.push('Building the route…')
  else if (h.reveal) parts.push(vehicle.playing ? 'Starting the drive…' : 'Route ready: Play (or Start in the app)')
  else if (h.route) parts.push('Driving')
  else if (h.error) parts.push(`App says: ${h.error}`)
  else parts.push(st.place ? `Parked: ${st.place}` : 'Ready: Find a spot or Play')
  const mode =
    vehicle.mode === 'path'
      ? {
          wrong: 'off the route',
          join: 'joining the route',
          walk: 'walking',
          manual: vehicle.cruising ? 'driven by hand' : 'driving to the tapped spot',
        }[vehicle.pathKind ?? 'wrong']
      : vehicle.mode === 'stopped'
        ? vehicle.leftRoute
          ? 'waiting for a new route'
          : 'stopped'
        : vehicle.mode === 'route'
          ? 'on the route'
          : 'at the car'
  const total = vehicle.cum.at(-1) ?? 0
  const along = vehicle.route ? ` · ${Math.round(vehicle.along)} of ${Math.round(total)} m` : ''
  const clock = new Date(app!.now()).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
  if (!note || performance.now() > note.until)
    statusEl.textContent = `${parts[0]} · car ${mode}${along} · ${clock} · ${app!.rate()}x · ${app!.fps()} fps`
  const scrub = $<HTMLInputElement>('scrub')
  if (vehicle.route && document.activeElement !== scrub)
    scrub.value = String(Math.round((vehicle.along / (total || 1)) * 1000))
}

const KEY_EVENTS = new Set([
  'route_requested',
  'route_generated',
  'drive_started',
  'route_rerouted',
  'route_reroute_failed',
  'route_end_reached',
  'park_guess_shown',
  'spot_saved',
  'route_generation_failed',
])
function onAppEvent(e: SimEvent) {
  if (e.type === 'error' || e.type === 'console_error') say(`Error: ${String(e.data?.message)}`)
  scheduleLog()
}
let logTimer = 0
function scheduleLog() {
  if (logTimer) return
  logTimer = window.setTimeout(() => {
    logTimer = 0
    renderLog()
  }, 300)
}

/** The numbers worth judging a drive by, worked out from the app's events. */
export function summarize(evs: SimEvent[], fps: number[]) {
  const plans = evs.filter((e) => e.type === 'plan').map((e) => Number(e.data?.ms))
  const trackOf = (name: string) => evs.filter((e) => e.type === 'track' && e.data?.event === name)
  // Each time off the route: how long until the new route (sim seconds), and whether it came.
  const reroutes: { offAt: number; after: number | null }[] = []
  let off: SimEvent | null = null
  for (const e of evs) {
    if (e.type === 'off_route') off ??= e
    if (e.type === 'track' && e.data?.event === 'route_rerouted' && off) {
      reroutes.push({ offAt: off.t, after: (e.t - off.t) / 1000 })
      off = null
    }
    if (e.type === 'on_route' && off) {
      reroutes.push({ offAt: off.t, after: null })
      off = null
    }
  }
  const firstFind = evs.find((e) => e.type === 'find' || (e.type === 'track' && e.data?.event === 'route_requested'))
  const firstPlan = firstFind && evs.find((e) => e.type === 'plan' && e.real >= firstFind.real)
  const tiles = evs.filter((e) => e.type === 'tile')
  const tileMs = tiles.map((e) => Number(e.data?.ms))
  const longs = evs.filter((e) => e.type === 'longtask').map((e) => Number(e.data?.ms))
  const errors = evs.filter((e) => e.type === 'error' || e.type === 'console_error')
  const sorted = [...plans].sort((a, b) => a - b)
  return {
    firstRouteMs: firstPlan ? Number(firstPlan.data?.ms) : null,
    firstRouteStops: firstPlan ? Number(firstPlan.data?.stops) : null,
    plans: plans.length,
    planMedianMs: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
    planMaxMs: sorted.at(-1) ?? null,
    rerouted: trackOf('route_rerouted').length,
    rerouteFailed: trackOf('route_reroute_failed').length,
    reroutes,
    tiles: tiles.length,
    tileMaxMs: tileMs.length ? Math.max(...tileMs) : null,
    tileTotalMs: tileMs.reduce((a, b) => a + b, 0),
    longTasks: longs.length,
    longTaskMaxMs: longs.length ? Math.max(...longs) : null,
    fpsAvg: fps.length ? Math.round(fps.reduce((a, b) => a + b, 0) / fps.length) : null,
    fpsMin: fps.length ? Math.min(...fps) : null,
    parkedAsk: trackOf('park_guess_shown').length > 0,
    // After a drive started: the scenario's own car doesn't count.
    saved: (() => {
      const started = trackOf('drive_started')[0]
      return !!started && trackOf('spot_saved').some((e) => e.t > started.t)
    })(),
    errors: errors.map((e) => String(e.data?.message)),
  }
}

function renderLog() {
  const s = summarize(events, fpsSamples)
  const t = (ms: number | null) => (ms == null ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`)
  const rows: [string, string][] = [
    ['First route', s.firstRouteMs == null ? '—' : `${t(s.firstRouteMs)}, ${s.firstRouteStops} blocks`],
    ['Route plans', s.plans ? `${s.plans} · median ${t(s.planMedianMs)} · slowest ${t(s.planMaxMs)}` : '—'],
    [
      'Reroutes',
      `${s.rerouted}${s.rerouteFailed ? ` (${s.rerouteFailed} failed tries)` : ''}${
        s.reroutes.length
          ? ': ' +
            s.reroutes
              .map((r) => (r.after == null ? 'back on route, none needed' : `${r.after.toFixed(1)} s off route`))
              .join(', ')
          : ''
      }`,
    ],
    ['Tiles', s.tiles ? `${s.tiles} files · ${t(s.tileTotalMs)} total · slowest ${t(s.tileMaxMs)}` : '—'],
    ['Long tasks', s.longTasks ? `${s.longTasks} · longest ${t(s.longTaskMaxMs)}` : 'none'],
    ['Frame rate', s.fpsAvg == null ? '—' : `${s.fpsAvg} fps average, ${s.fpsMin} lowest while driving`],
    ['Parked on…?', s.parkedAsk ? 'asked' : '—'],
    ['Spot saved', s.saved ? 'yes' : '—'],
    ['Errors', s.errors.length ? `${s.errors.length}: ${s.errors.slice(-2).join(' | ')}` : 'none'],
  ]
  const dl = $('summary')
  dl.innerHTML = ''
  for (const [k, v] of rows) {
    const dt = document.createElement('dt')
    dt.textContent = k
    const dd = document.createElement('dd')
    dd.textContent = v
    dl.append(dt, dd)
  }
  const box = $('log')
  box.innerHTML = ''
  for (const e of events.slice(-300).reverse()) {
    const div = document.createElement('div')
    const name = e.type === 'track' ? String(e.data?.event) : e.type
    if (e.type === 'error' || e.type === 'console_error') div.className = 'error'
    else if (KEY_EVENTS.has(name) || e.type === 'sim' || e.type === 'car_saved') div.className = 'key'
    const { event: _event, ...rest } = e.data ?? {}
    const clock = new Date(e.t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour12: false })
    div.textContent = `${clock}  ${name}  ${Object.keys(rest).length ? JSON.stringify(rest) : ''}`
    box.append(div)
  }
}
$('copy').addEventListener('click', () => {
  const text = JSON.stringify({ setup, summary: summarize(events, fpsSamples), events }, null, 1)
  void navigator.clipboard.writeText(text).then(
    () => say('Log copied.'),
    () => say('Couldn’t copy (the clipboard needs https or localhost).'),
  )
})
$('clear').addEventListener('click', () => {
  events.length = 0
  fpsSamples = []
  renderLog()
})

renderSetup()
renderPlay()
setInterval(renderLog, 2000)
// Back to where the last visit left off, or a first scenario.
if (localStorage.getItem(SIM_KEY)) frame.src = `${import.meta.env.BASE_URL}?sim=1&geo=granted`
else loadApp()

// --- New York time for the date field ------------------------------------------------------------------------------

/** "2027-01-05T08:00" on a New York clock, as ms since the epoch. */
function nyToEpoch(s: string): number {
  const [d, t] = s.split('T')
  const [y, mo, da] = d.split('-').map(Number)
  const [h, mi] = (t ?? '00:00').split(':').map(Number)
  const wall = Date.UTC(y, mo - 1, da, h, mi)
  let at = wall - nyOffset(wall)
  at = wall - nyOffset(at)
  return at
}
function nyOffset(ms: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(ms)
      .map((p) => [p.type, p.value]),
  )
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  return asUtc - Math.floor(ms / 1000) * 1000
}
function epochToNy(ms: number): string {
  const local = new Date(ms + nyOffset(ms))
  return local.toISOString().slice(0, 16)
}
