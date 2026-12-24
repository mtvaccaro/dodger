import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { LngLat } from '../../engine/geo.ts'
import { searchOnline } from '../../ui/geocode.ts'
import { SIM_KEY, type SimEvent, type SimSetup } from './bus.ts'
import { openLink, type Cmd, type SimStatus, type ToApp, type ToController } from './link.ts'
import type { Steer } from './path.ts'
import { PRESETS, type Preset } from './presets.ts'

/**
 * The drive simulator's controller (sim.html). Pick a neighborhood and Dodger opens in its own tab (`/app/?sim`), clean,
 * as a driver sees it, with the car parked there; the app tab runs the simulated car (agent.ts, car.ts) and this page
 * sends it commands and shows what it reports, over a BroadcastChannel (link.ts). Dev server, Vercel previews and
 * DODGER_SIM=1 builds only.
 */
maplibregl.setWorkerUrl(maplibreWorkerUrl)

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const NYC = { minLng: -74.26, minLat: 40.49, maxLng: -73.69, maxLat: 40.92 }
const APP_TAB = 'dodger-app'
const NO_FPS: SimStatus['fps'] = { avg: null, min: null }

// --- Setup, kept between visits ------------------------------------------------------------------------------------

const HOST_KEY = 'dodger.simHost'
type HostSaved = { setup: SimSetup; presets: Preset[]; preset: string; rate?: number; mph?: number }
const saved: HostSaved = (() => {
  const p = PRESETS[0]
  const base: HostSaved = {
    setup: {
      id: '',
      car: p.car,
      home: p.home,
      walk: 5,
      mode: 'max',
      view: '3d',
      at: nyToEpoch('2027-01-05T08:00'),
      carSaved: true,
      firstBuild: false,
      autoTap: false,
    },
    presets: [],
    preset: p.name,
  }
  try {
    const v = JSON.parse(localStorage.getItem(HOST_KEY) ?? 'null') as HostSaved | null
    if (v?.setup) return { ...base, ...v, setup: { ...base.setup, ...v.setup } }
  } catch {
    // Start over.
  }
  return base
})()
const persist = () => localStorage.setItem(HOST_KEY, JSON.stringify(saved))
const setup = saved.setup
const allPresets = () => [...PRESETS, ...saved.presets]

/** The scenario the app tab should be running: the last one opened from here, or the one an app tab reports. */
let scenario = setup.id

// --- Opening the app -----------------------------------------------------------------------------------------------

/**
 * Write the scenario for the app to pick up, and point the link at the app tab. Links with a target, so the browser
 * opens (or reuses) the tab itself: no popup blocker, on a phone too.
 */
function prepare(a: HTMLAnchorElement, car: LngLat, home: LngLat) {
  setup.car = car
  setup.home = home
  setup.id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  scenario = setup.id
  persist()
  localStorage.setItem(SIM_KEY, JSON.stringify({ setup, fresh: true }))
  a.href = `${import.meta.env.BASE_URL}?sim=1&geo=granted&s=${setup.id}`
  events.length = 0
  last = null
  pending.clear()
  lastSeen = 0
  renderLog()
  setStatus('Opening the app…')
}

function renderPresets() {
  const box = $('presets')
  box.innerHTML = ''
  for (const p of allPresets()) {
    const a = document.createElement('a')
    a.target = APP_TAB
    a.href = `${import.meta.env.BASE_URL}?sim=1&geo=granted`
    const [borough, place] = p.name.includes(': ') ? p.name.split(': ') : ['Saved', p.name]
    a.innerHTML = '<span class="borough"></span><span class="place"></span>'
    a.querySelector('.borough')!.textContent = borough
    a.querySelector('.place')!.textContent = place
    a.classList.toggle('current', p.name === saved.preset)
    a.addEventListener('click', () => {
      saved.preset = p.name
      // A new car spot and home in the neighborhood each time: the app saves the car on the nearest block with rules.
      // `?fixed` (the e2e tests) keeps the preset's own pair, so a run can be repeated.
      const car = FIXED ? p.car : jitter(p.car, 0, 350)
      prepare(a, car, FIXED ? p.home : jitter(car, 250, 550))
      renderSetup()
      map?.fit([setup.car, setup.home])
    })
    box.append(a)
  }
  $<HTMLButtonElement>('delPreset').disabled = !saved.presets.some((p) => p.name === saved.preset)
}
const FIXED = new URLSearchParams(location.search).has('fixed')
/** A random point `min` to `max` m from `p`. */
function jitter(p: LngLat, min: number, max: number): LngLat {
  const d = min + Math.sqrt(Math.random()) * (max - min)
  const a = Math.random() * 2 * Math.PI
  const lat = p[1] + (Math.cos(a) * d) / 111_320
  const lng = p[0] + (Math.sin(a) * d) / (111_320 * Math.cos((p[1] * Math.PI) / 180))
  return [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]
}
$<HTMLAnchorElement>('openCustom').addEventListener('click', (e) =>
  prepare(e.currentTarget as HTMLAnchorElement, setup.car, setup.home),
)
$('showApp').addEventListener('click', () => {
  // Brings the app tab forward where the browser allows it, without reloading it.
  const w = window.open('', APP_TAB)
  if (w && w.location.href === 'about:blank') {
    w.close()
    note('No app tab yet: pick a neighborhood.')
  } else w?.focus()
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
  $<HTMLInputElement>('autoTap').checked = setup.autoTap
  $<HTMLSelectElement>('speed').value = String(saved.rate ?? 1)
  $<HTMLSelectElement>('mph').value = String(saved.mph ?? 25)
  map?.markers()
  persist()
}
for (const id of ['walk', 'mode', 'view', 'when', 'carSaved', 'firstBuild', 'autoTap'] as const)
  $(id).addEventListener('change', () => {
    setup.walk = Number($<HTMLSelectElement>('walk').value) as 5 | 10 | 15
    setup.mode = $<HTMLSelectElement>('mode').value as 'max' | 'quick'
    setup.view = $<HTMLSelectElement>('view').value as '3d' | 'map'
    const when = $<HTMLInputElement>('when').value
    if (when) setup.at = nyToEpoch(when)
    setup.carSaved = $<HTMLInputElement>('carSaved').checked
    setup.firstBuild = $<HTMLInputElement>('firstBuild').checked
    setup.autoTap = $<HTMLInputElement>('autoTap').checked
    renderSetup()
  })
$('nowBtn').addEventListener('click', () => {
  setup.at = Date.now()
  renderSetup()
})

// --- Search and the map (Advanced) ---------------------------------------------------------------------------------

let picking: 'car' | 'home' | null = null
function setPicking(which: 'car' | 'home' | null) {
  picking = which
  $('carPick').classList.toggle('on', which === 'car')
  $('homePick').classList.toggle('on', which === 'home')
  if (which) note(`Tap the map to put the ${which} there.`)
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
        map?.fit([setup.car, setup.home])
      })
      li.append(b)
      list.append(li)
    }
    if (!places.length) list.innerHTML = '<li class="muted">Nothing found in NYC.</li>'
  } catch (e) {
    if ((e as Error).name !== 'AbortError') list.innerHTML = '<li class="muted">Search didn’t answer.</li>'
  }
}

/** Made the first time Advanced opens: the simple flow needs no map. */
let map: ReturnType<typeof makeMap> | null = null
$('advanced').addEventListener('toggle', () => {
  if (!($('advanced') as HTMLDetailsElement).open) return
  map ??= makeMap()
  map.resize()
})
function makeMap() {
  const m = new maplibregl.Map({
    container: $('map'),
    style: 'https://tiles.openfreemap.org/styles/dark',
    center: last?.pos ?? setup.car,
    zoom: 14.5,
  })
  m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
  const glyph = (g: string) => {
    const el = document.createElement('div')
    el.className = 'marker'
    el.textContent = g
    return el
  }
  const carMarker = new maplibregl.Marker({ element: glyph('🚗') }).setLngLat(setup.car).addTo(m)
  const homeMarker = new maplibregl.Marker({ element: glyph('⌂') }).setLngLat(setup.home).addTo(m)
  const vehicleEl = document.createElement('div')
  vehicleEl.className = 'vehicle'
  const vehicleMarker = new maplibregl.Marker({ element: vehicleEl })
  let ready = false
  let routeKey = -1
  const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] })
  const line = (id: string, l: LngLat[] | null) =>
    (m.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(
      l && l.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: l } } : empty(),
    )
  m.on('load', () => {
    ready = true
    const layers: [string, maplibregl.LineLayerSpecification['paint']][] = [
      ['route', { 'line-color': '#38bdf8', 'line-width': 5, 'line-opacity': 0.85 }],
      ['detour', { 'line-color': '#f87171', 'line-width': 4, 'line-dasharray': [1.5, 1.5] }],
    ]
    for (const [id, paint] of layers) {
      m.addSource(id, { type: 'geojson', data: empty() })
      m.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint })
    }
  })
  m.on('click', (e) => {
    const p: LngLat = [e.lngLat.lng, e.lngLat.lat]
    if (!picking) return send({ type: 'driveTo', to: p })
    setup[picking] = p
    setPicking(null)
    renderSetup()
    note('Open the app with these to use it.')
  })
  return {
    resize: () => m.resize(),
    fit(points: LngLat[]) {
      const b = new maplibregl.LngLatBounds()
      points.forEach((p) => b.extend(p))
      m.fitBounds(b, { padding: 50, maxZoom: 16, duration: 400 })
    },
    markers() {
      carMarker.setLngLat(setup.car)
      homeMarker.setLngLat(setup.home)
    },
    show(s: SimStatus) {
      if (!ready) return
      if (s.routeKey !== routeKey) {
        routeKey = s.routeKey
        line('route', s.route)
      }
      line('detour', s.detour)
      if (!s.pos) return
      vehicleMarker.setLngLat(s.pos)
      if (!vehicleEl.isConnected) vehicleMarker.addTo(m)
      const px = m.project(s.pos)
      const { clientWidth: w, clientHeight: h } = m.getContainer()
      if (!picking && w > 0 && (px.x < w * 0.15 || px.x > w * 0.85 || px.y < h * 0.15 || px.y > h * 0.85))
        m.easeTo({ center: s.pos, duration: 600 })
    },
  }
}

// --- Talking to the app tab ----------------------------------------------------------------------------------------

const events: SimEvent[] = []
let last: SimStatus | null = null
let lastSeen = 0
let nextId = 1
/** Commands the app tab hasn't confirmed: sent again when it says hello (a phone tab waking up). */
const pending = new Map<number, Cmd>()
const link = openLink<ToController, ToApp>(onMsg)

function send(cmd: Cmd) {
  if (!scenario) return note('Pick a neighborhood first.')
  const id = nextId++
  pending.set(id, cmd)
  link.send({ kind: 'cmd', id, scenario, cmd })
  if (performance.now() - lastSeen > 3000) note('The app tab will do this when it’s back in front.')
}

function onMsg(m: ToController) {
  if (m.kind === 'ack') return void pending.delete(m.id)
  // An app tab running a scenario this page didn't open (this page reloaded): follow it.
  if (m.kind === 'hello' && m.scenario !== scenario && (!scenario || performance.now() - lastSeen > 3000)) {
    scenario = m.scenario
    events.length = 0
    link.send({ kind: 'sync' })
  }
  if ('scenario' in m && m.scenario !== scenario) return
  lastSeen = performance.now()
  switch (m.kind) {
    case 'hello':
      for (const [id, cmd] of pending) link.send({ kind: 'cmd', id, scenario, cmd })
      if (!pending.size) {
        send({ type: 'speed', rate: Number($<HTMLSelectElement>('speed').value) })
        send({ type: 'mph', mph: Number($<HTMLSelectElement>('mph').value) })
      }
      return
    case 'status':
      last = m.status
      setStatus(m.status.text)
      $('play').textContent = m.status.playing ? 'Pause' : 'Play'
      map?.show(m.status)
      return
    case 'event':
      events.push(m.event)
      if (events.length > 2000) events.splice(0, 500)
      if (m.event.type === 'error' || m.event.type === 'console_error') note(`Error: ${String(m.event.data?.message)}`)
      scheduleLog()
      return
    case 'backlog':
      events.splice(0, events.length, ...m.events)
      scheduleLog()
      return
    case 'note':
      note(m.text)
  }
}
link.send({ kind: 'sync' })
setInterval(() => {
  if (scenario && last && performance.now() - lastSeen > 3000)
    setStatus('The app tab isn’t answering. On a phone it pauses while this tab is in front.')
}, 1000)

// --- Controls ------------------------------------------------------------------------------------------------------

$('play').addEventListener('click', () => send({ type: last?.playing ? 'pause' : 'play' }))
$<HTMLSelectElement>('speed').addEventListener('change', (e) => {
  saved.rate = Number((e.target as HTMLSelectElement).value)
  persist()
  send({ type: 'speed', rate: saved.rate })
})
$<HTMLSelectElement>('mph').addEventListener('change', (e) => {
  saved.mph = Number((e.target as HTMLSelectElement).value)
  persist()
  send({ type: 'mph', mph: saved.mph })
})
$('wrong').addEventListener('click', () => send({ type: 'wrong' }))
$('detour').addEventListener('click', () => send({ type: 'detour' }))
$('park').addEventListener('click', () => send({ type: 'stop' }))
$('skip').addEventListener('click', () => send({ type: 'skip' }))
$('walkAway').addEventListener('click', () => send({ type: 'walk' }))
$('follow').addEventListener('click', () => send({ type: 'follow' }))
const steer = (s: Steer) => send({ type: 'steer', steer: s })
$('ahead').addEventListener('click', () => steer('straight'))
$('left').addEventListener('click', () => steer('left'))
$('right').addEventListener('click', () => steer('right'))
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).closest('input, select, textarea')) return
  const keys: Record<string, () => void> = {
    ArrowUp: () => steer('straight'),
    ArrowLeft: () => steer('left'),
    ArrowRight: () => steer('right'),
    ArrowDown: () => send({ type: 'stop' }),
    ' ': () => $('play').click(),
  }
  const k = keys[e.key]
  if (!k) return
  e.preventDefault()
  k()
})

// --- Status and what happened --------------------------------------------------------------------------------------

function setStatus(text: string) {
  $('status').textContent = text
}
let noteTimer = 0
/** A message from a control or the app: shown under the status for a few seconds. */
function note(text: string) {
  $('note').textContent = text
  clearTimeout(noteTimer)
  noteTimer = window.setTimeout(() => ($('note').textContent = ''), 5000)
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
let logTimer = 0
function scheduleLog() {
  if (logTimer) return
  logTimer = window.setTimeout(() => {
    logTimer = 0
    renderLog()
  }, 300)
}

/** The numbers worth judging a drive by, worked out from the app's events. */
export function summarize(evs: SimEvent[], fps: SimStatus['fps']) {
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
    fpsAvg: fps.avg,
    fpsMin: fps.min,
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
  const s = summarize(events, last?.fps ?? NO_FPS)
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
    else if (KEY_EVENTS.has(name) || e.type === 'sim' || e.type === 'voice' || e.type === 'note' || e.type === 'cmd' || e.type === 'car_saved') div.className = 'key'
    const { event: _event, ...rest } = e.data ?? {}
    const clock = new Date(e.t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour12: false })
    div.textContent = `${clock}  ${name}  ${Object.keys(rest).length ? JSON.stringify(rest) : ''}`
    box.append(div)
  }
}
$('copy').addEventListener('click', () => {
  const text = JSON.stringify({ setup, summary: summarize(events, last?.fps ?? NO_FPS), events }, null, 1)
  void navigator.clipboard.writeText(text).then(
    () => note('Log copied.'),
    () => note('Couldn’t copy (the clipboard needs https or localhost).'),
  )
})
$('clear').addEventListener('click', () => {
  events.length = 0
  renderLog()
})

renderSetup()
renderLog()
setInterval(renderLog, 2000)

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
