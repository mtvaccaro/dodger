// Throttled Chromium harness: fetch + parse a dataset, turn its block sides into GeoJSON lines, draw them in MapLibre
// (blank style, so only the block lines cost anything) and wait for the map to go idle. Also parses a 3D scene file.
// node scripts/spike/citywide/maplines.mjs <cpuRate> label=file.json ... [scene:label=file.json ...]
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
const root = new URL('../../../', import.meta.url).pathname
const [rate, ...args] = process.argv.slice(2)
const files = new Map()
const page = `<!doctype html><html><head><link rel=stylesheet href="/m/maplibre-gl.css"><style>html,body,#m{margin:0;width:390px;height:844px}</style></head><body><div id=m></div>
<script type=module>
import * as maplibregl from '/m/maplibre-gl.mjs'
maplibregl.setWorkerUrl('/m/maplibre-gl-worker.mjs')
window.run = async (url) => {
  const t0 = performance.now()
  const ds = await (await fetch(url)).json()
  const t1 = performance.now()
  const features = ds.blockFaces.map((f) => ({ type: 'Feature', properties: { id: f.id, ok: f.disqualified ? 0 : 1 },
    geometry: { type: 'LineString', coordinates: ds.segments[f.segment].nodes.map((n) => ds.nodes[n]) } }))
  const t2 = performance.now()
  const map = new maplibregl.Map({ container: 'm', style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#111' } }] },
    center: [-73.9776, 40.6731], zoom: 14.5, attributionControl: false })
  await new Promise((r) => map.on('load', r))
  map.addSource('faces', { type: 'geojson', data: { type: 'FeatureCollection', features } })
  map.addLayer({ id: 'faces', type: 'line', source: 'faces', paint: { 'line-width': 3, 'line-color': ['case', ['==', ['get', 'ok'], 1], '#4c4', '#c44'] } })
  await new Promise((r) => map.once('idle', r))
  const t3 = performance.now()
  map.jumpTo({ center: [-73.95, 40.65], zoom: 15 })
  await new Promise((r) => map.once('idle', r))
  const t4 = performance.now()
  const heap = performance.memory?.usedJSHeapSize ?? 0
  map.remove()
  return { faces: features.length, fetchParse: t1 - t0, geojson: t2 - t1, firstIdle: t3 - t2, panIdle: t4 - t3, heapMB: heap / 1e6 }
}
window.scene = async (url) => { const t0 = performance.now(); const s = await (await fetch(url)).json(); return { parse: performance.now() - t0, lots: s.lots.length, heapMB: (performance.memory?.usedJSHeapSize ?? 0) / 1e6 } }
</script></body></html>`
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const a of args) {
  const scene = a.startsWith('scene:')
  const [label, file] = a.replace(/^scene:/, '').split('=')
  const ctx = await browser.newContext()
  const p = await ctx.newPage()
  await p.route('http://h.test/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: page })
    if (path.startsWith('/m/')) return route.fulfill({ contentType: extname(path) === '.css' ? 'text/css' : 'text/javascript', body: readFileSync(root + 'node_modules/maplibre-gl/dist/' + path.slice(3)) })
    if (path === '/data.json') return route.fulfill({ contentType: 'application/json', body: readFileSync(file) })
    return route.fulfill({ status: 404 })
  })
  p.on('console', (m) => process.env.DEBUG && console.log('console', m.text()))
  p.on('pageerror', (e) => console.log('pageerror', e.message))
  await p.goto('http://h.test/')
  await p.waitForFunction(() => window.run)
  const cdp = await ctx.newCDPSession(p)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) })
  const r = await p.evaluate(scene ? 'window.scene("/data.json")' : 'window.run("/data.json")')
  const f = (x) => (typeof x === 'number' ? Math.round(x) : x)
  console.log(`cpu x${rate} ${scene ? 'scene ' : ''}${label}: ${Object.entries(r).map(([k, v]) => `${k} ${f(v)}`).join(', ')}`)
  await ctx.close()
}
await browser.close()
