// Writes the covered land of each borough to scripts/build-data/areas/<borough>.json, from DCP Borough Boundaries
// (NYC Open Data gthc-hcne): the land rings named in RINGS, simplified to about 10 m. Run by hand when the list of
// rings changes:  node scripts/build-data/areas.ts
// Brooklyn keeps brooklyn.json, its largest ring, written the same way before the other boroughs came in.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { LngLat } from '../../src/engine/geo.ts'
import { pointInPolygon } from './geo.ts'

/** Each borough's rings, by a point inside each. Islands with no street parking (Rikers, Randalls, Roosevelt) stay out. */
const RINGS: Record<string, { name: string; at: LngLat[] }> = {
  bronx: { name: 'Bronx', at: [[-73.89, 40.85], [-73.786, 40.847]] }, // the mainland, City Island
  queens: { name: 'Queens', at: [[-73.83, 40.73], [-73.84, 40.58], [-73.818, 40.608]] }, // the mainland, the Rockaways, Broad Channel
  manhattan: { name: 'Manhattan', at: [[-73.97, 40.78], [-73.91, 40.876]] }, // the island, Marble Hill
  'staten-island': { name: 'Staten Island', at: [[-74.15, 40.58]] }, // the island
}
const TOLERANCE_M = 10

const KX = 84_300
const KY = 110_540

/** Douglas–Peucker in meters. */
function simplify(ring: LngLat[], tol: number): LngLat[] {
  const keep = new Uint8Array(ring.length)
  keep[0] = keep[ring.length - 1] = 1
  const stack: [number, number][] = [[0, ring.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = [ring[a][0] * KX, ring[a][1] * KY]
    const [bx, by] = [ring[b][0] * KX, ring[b][1] * KY]
    const dx = bx - ax
    const dy = by - ay
    const l2 = dx * dx + dy * dy
    let worst = -1
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [ring[i][0] * KX, ring[i][1] * KY]
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
      if (d > worst) [worst, at] = [d, i]
    }
    if (worst > tol) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  return ring.filter((_, i) => keep[i]).map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6])
}

const raw = fileURLToPath(new URL('../../data/raw/', import.meta.url))
const src = `${raw}boroughs.geojson`
if (!existsSync(src)) {
  mkdirSync(raw, { recursive: true })
  const res = await fetch('https://data.cityofnewyork.us/resource/gthc-hcne.geojson')
  if (!res.ok) throw new Error(`${res.status} for gthc-hcne`)
  writeFileSync(src, await res.text())
}
type Feature = { properties: { boroname: string }; geometry: { type: string; coordinates: number[][][][] | number[][][] } }
const features = (JSON.parse(readFileSync(src, 'utf8')) as { features: Feature[] }).features

for (const [id, { name, at }] of Object.entries(RINGS)) {
  const f = features.find((x) => x.properties.boroname === name)
  if (!f) throw new Error(`no boundary for ${name}`)
  const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as LngLat[][][]
  const rings = at.map((p) => {
    const poly = polys.find((pl) => pointInPolygon(p, pl[0]))
    if (!poly) throw new Error(`${name}: no ring holds ${p}`)
    return simplify(poly[0], TOLERANCE_M)
  })
  writeFileSync(new URL(`./areas/${id}.json`, import.meta.url), JSON.stringify(rings))
  console.log(`${id}: ${rings.map((r) => r.length).join(' + ')} points`)
}
