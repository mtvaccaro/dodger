import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { haversineMeters, PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'
import type { Scene } from './mockGps.ts'

// The drop-a-pin page (/gps.html, dev server only). See src/dev/mockGps.ts for the app side.
maplibregl.setWorkerUrl(maplibreWorkerUrl)

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const status = $('status')
const driveBtn = $<HTMLButtonElement>('drive')
const speedSel = $<HTMLSelectElement>('speed')

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/dark',
  center: PARK_SLOPE_CENTER,
  zoom: 15,
})
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')

const pinEl = document.createElement('div')
pinEl.className = 'pin'
const pin = new maplibregl.Marker({ element: pinEl, draggable: true })
let pinAt: LngLat | null = null
let scene: Scene | null = null
let driving: number | null = null

function setPin(p: LngLat, send = true) {
  pinAt = p
  pin.setLngLat(p)
  if (!pin.getElement().isConnected) pin.addTo(map)
  if (send) void post('/__gps/pos', { lng: p[0], lat: p[1] })
  if (!driving) status.textContent = 'The app is following the pin.'
}

async function post(url: string, body: unknown) {
  await fetch(url, { method: 'POST', body: JSON.stringify(body) }).catch(() => {
    status.textContent = 'Lost the dev server. Is `npm run dev` running?'
  })
}

map.on('click', (e) => {
  stopDriving()
  setPin([e.lngLat.lng, e.lngLat.lat])
})
let lastDragSend = 0
pin.on('drag', () => {
  stopDriving()
  const now = Date.now()
  if (now - lastDragSend < 250) return
  lastDragSend = now
  const { lng, lat } = pin.getLngLat()
  setPin([lng, lat])
})
pin.on('dragend', () => {
  const { lng, lat } = pin.getLngLat()
  setPin([lng, lat])
})

$('real').addEventListener('click', () => {
  stopDriving()
  pinAt = null
  pin.remove()
  void post('/__gps/pos', 'real')
  status.textContent = 'Real GPS. Drop a pin to take over.'
})

// Follow the app: what it's drawing, plus the pin when it was set from another tool window.
const events = new EventSource('/__gps/events')
events.addEventListener('pos', (e) => {
  const p = JSON.parse((e as MessageEvent<string>).data) as { lng: number; lat: number } | 'real' | null
  if (p && p !== 'real' && !pinAt) setPin([p.lng, p.lat], false)
})
events.addEventListener('scene', (e) => {
  scene = JSON.parse((e as MessageEvent<string>).data) as Scene | null
  drawScene()
})

const homeMarker = marker('⌂')
const carMarker = marker('🚗')
function marker(glyph: string) {
  const el = document.createElement('div')
  el.className = 'marker'
  el.textContent = glyph
  return new maplibregl.Marker({ element: el })
}

let fitted = false
let loaded = false
function drawScene() {
  // isStyleLoaded() can be false well after 'load' while images resolve; the load handler draws once ready.
  if (!loaded) return
  const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
  ;(map.getSource('route') as maplibregl.GeoJSONSource | undefined)?.setData(scene?.route ?? empty)
  for (const [m, at] of [
    [homeMarker, scene?.home],
    [carMarker, scene?.car],
  ] as const) {
    if (at) m.setLngLat(at).addTo(map)
    else m.remove()
  }
  driveBtn.disabled = !scene?.polyline?.length
  if (!driving)
    driveBtn.textContent = scene?.polyline?.length ? 'Drive the route' : 'Drive the route (plan one in the app)'
  const leg = scene?.route?.features.find((f) => f.properties?.kind === 'leg')
  if (leg && !fitted) {
    fitted = true
    const b = new maplibregl.LngLatBounds()
    leg.geometry.coordinates.forEach((c) => b.extend(c as LngLat))
    map.fitBounds(b, { padding: 120, maxZoom: 17 })
  }
  if (!scene?.route) fitted = false
}

map.on('load', () => {
  loaded = true
  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: 'route',
    type: 'line',
    source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['match', ['get', 'kind'], 'done', '#6b7280', '#38bdf8'],
      'line-width': ['match', ['get', 'kind'], 'leg', 6, 4],
      'line-opacity': ['match', ['get', 'kind'], 'leg', 1, 'done', 0.5, ['coalesce', ['get', 'fade'], 0.5]],
    },
  })
  drawScene()
})

// "Drive the route": move the pin along the app's drive from the nearest point to it, at the chosen speed.
driveBtn.addEventListener('click', () => (driving ? stopDriving() : startDriving()))

function startDriving() {
  const line = scene?.polyline
  if (!line || line.length < 2) return
  const cum = cumulative(line)
  let along = pinAt ? nearestAlong(line, cum, pinAt) : 0
  let last = performance.now()
  driveBtn.textContent = 'Stop'
  status.textContent = 'Driving the route. Click the map to stop.'
  driving = window.setInterval(() => {
    const now = performance.now()
    along += Number(speedSel.value) * ((now - last) / 1000)
    last = now
    if (along >= cum.at(-1)!) {
      setPin(line.at(-1)!)
      return stopDriving('Reached the end of the route.')
    }
    setPin(pointAt(line, cum, along))
  }, 500)
}

function stopDriving(message?: string) {
  if (driving == null) return
  clearInterval(driving)
  driving = null
  driveBtn.textContent = 'Drive the route'
  status.textContent = message ?? 'Stopped. The app is following the pin.'
}

function cumulative(line: LngLat[]): number[] {
  const out = [0]
  for (let i = 1; i < line.length; i++) out.push(out[i - 1] + haversineMeters(line[i - 1], line[i]))
  return out
}

function pointAt(line: LngLat[], cum: number[], m: number): LngLat {
  let i = 1
  while (i < line.length - 1 && cum[i] < m) i++
  const span = cum[i] - cum[i - 1] || 1
  const t = Math.min(1, Math.max(0, (m - cum[i - 1]) / span))
  return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]
}

/** Distance along the line of the point nearest to p (first match wins on routes that repeat a street). */
function nearestAlong(line: LngLat[], cum: number[], p: LngLat): number {
  let best = Infinity
  let bestAlong = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const kx = 84_300
    const ky = 110_540
    const dx = (b[0] - a[0]) * kx
    const dy = (b[1] - a[1]) * ky
    const len2 = dx * dx + dy * dy || 1
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * kx * dx + (p[1] - a[1]) * ky * dy) / len2))
    const d = Math.hypot((p[0] - a[0]) * kx - t * dx, (p[1] - a[1]) * ky - t * dy)
    if (d < best - 1) {
      best = d
      bestAlong = cum[i - 1] + t * Math.sqrt(len2)
    }
  }
  return bestAlong
}
