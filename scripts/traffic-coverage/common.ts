// Shared pieces for the traffic coverage test (DODGER-55): tile math, Brooklyn geography, providers.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { TileFeature } from './mvt.ts'

export type LngLat = [number, number]
export type Ring = LngLat[]
export type Polygon = Ring[]

export const DATA_DIR = process.env.TRAFFIC_DATA_DIR ?? 'data/raw/traffic-coverage'

/** 0 = data but no level, 1 low, 2 moderate, 3 heavy, 4 severe, 5 closed. */
export type Level = 0 | 1 | 2 | 3 | 4 | 5

export type Provider = {
  name: string
  maxZoom: number
  /** Optional setup before the first request (e.g. resolving a tile URL template). */
  init?(): Promise<void>
  url(z: number, x: number, y: number): string
  /** Map one decoded feature to a congestion level, or null when it isn't traffic. */
  level(f: TileFeature): Level | null
}

function needEnv(name: string) {
  const v = process.env[name]
  if (!v) throw new Error(`Set ${name} (the token is read from the environment and never written to disk).`)
  return v
}

const MAPBOX_LEVEL: Record<string, Level> = { low: 1, moderate: 2, heavy: 3, severe: 4 }

export const PROVIDERS: Record<string, () => Provider> = {
  // https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/
  mapbox: () => {
    const token = needEnv('MAPBOX_TOKEN')
    return {
      name: 'mapbox',
      maxZoom: 16,
      url: (z, x, y) =>
        `https://api.mapbox.com/v4/mapbox.mapbox-traffic-v1/${z}/${x}/${y}.vector.pbf?access_token=${token}`,
      level: (f) => {
        if (f.layer !== 'traffic') return null
        if (f.props.closed === 'yes') return 5
        return MAPBOX_LEVEL[String(f.props.congestion)] ?? 0
      },
    }
  },
  // https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles
  // relative0 style: traffic_level is current speed / free-flow speed. Check property names with `inspect` first.
  tomtom: () => {
    const key = needEnv('TOMTOM_KEY')
    return {
      name: 'tomtom',
      maxZoom: 22,
      url: (z, x, y) => `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/${z}/${x}/${y}.pbf?key=${key}`,
      level: (f) => {
        if (f.props.road_closure === true || f.props.road_closure === 1) return 5
        const r = f.props.traffic_level
        if (typeof r !== 'number') return 0
        return r >= 0.8 ? 1 : r >= 0.6 ? 2 : r >= 0.4 ? 3 : 4
      },
    }
  },
  // Dry run only: OpenFreeMap's public road tiles (no key), with road class standing in for congestion.
  // Exercises fetching, decoding and the report without spending a vendor's quota.
  dryrun: () => {
    let template = ''
    return {
      name: 'dryrun',
      maxZoom: 14,
      init: async () => {
        const tj = (await (await fetch('https://tiles.openfreemap.org/planet')).json()) as { tiles: string[] }
        template = tj.tiles[0]
      },
      url: (z, x, y) => template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)),
      level: (f) => {
        if (f.layer !== 'transportation') return null
        const c = String(f.props.class)
        return c === 'primary' ? 3 : c === 'secondary' ? 2 : c === 'tertiary' ? 1 : c === 'minor' ? 0 : null
      },
    }
  },
}

// ---- tile math ------------------------------------------------------------

export function lngLatToTile(lng: number, lat: number, z: number): [number, number] {
  const n = 2 ** z
  const x = ((lng + 180) / 360) * n
  const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n
  return [x, y]
}

export function tileToLngLat(x: number, y: number, z: number): LngLat {
  const n = 2 ** z
  const lng = (x / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI
  return [lng, lat]
}

// ---- geometry -------------------------------------------------------------

export function inRing(p: LngLat, ring: Ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export const inPolygon = (p: LngLat, poly: Polygon) => inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h))
export const inAny = (p: LngLat, polys: Polygon[]) => polys.some((poly) => inPolygon(p, poly))

export function bboxOf(polys: Polygon[]) {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const poly of polys)
    for (const [x, y] of poly[0]) {
      w = Math.min(w, x)
      e = Math.max(e, x)
      s = Math.min(s, y)
      n = Math.max(n, y)
    }
  return { w, s, e, n }
}

/** Local meters around Brooklyn, good to well under 1% over the borough. */
const LAT0 = 40.65
const M_PER_DEG_LAT = 111_132
const M_PER_DEG_LNG = 111_320 * Math.cos((LAT0 * Math.PI) / 180)
export const toMeters = ([lng, lat]: LngLat): [number, number] => [lng * M_PER_DEG_LNG, lat * M_PER_DEG_LAT]

// ---- cached downloads -----------------------------------------------------

export async function cachedJson<T>(file: string, url: string, init?: RequestInit): Promise<T> {
  const path = join(DATA_DIR, file)
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')) as T
  const res = await fetch(url, { ...init, headers: { 'User-Agent': 'dodger-traffic-coverage', ...init?.headers } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const body = await res.text()
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
  return JSON.parse(body) as T
}

type GeoJson = { features: { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } }[] }

function polygonsOf(geom: { type: string; coordinates: unknown }): Polygon[] {
  if (geom.type === 'Polygon') return [geom.coordinates as Polygon]
  if (geom.type === 'MultiPolygon') return geom.coordinates as Polygon[]
  return []
}

/** Brooklyn's land boundary, NYC Open Data Borough Boundaries (gthc-hcne). */
export async function brooklyn(): Promise<Polygon[]> {
  const g = await cachedJson<GeoJson>(
    'brooklyn.geojson',
    'https://data.cityofnewyork.us/resource/gthc-hcne.geojson?boroname=Brooklyn',
  )
  return g.features.flatMap((f) => polygonsOf(f.geometry))
}

/** Brooklyn's 2020 Neighborhood Tabulation Areas (9nt8-h7nd). */
export async function neighborhoods(): Promise<{ name: string; polys: Polygon[]; box: ReturnType<typeof bboxOf> }[]> {
  const g = await cachedJson<GeoJson>(
    'brooklyn-ntas.geojson',
    'https://data.cityofnewyork.us/resource/9nt8-h7nd.geojson?boroname=Brooklyn&$limit=500',
  )
  return g.features.map((f) => {
    const polys = polygonsOf(f.geometry)
    return { name: f.properties.ntaname ?? f.properties.nta2020 ?? '?', polys, box: bboxOf(polys) }
  })
}

/** Tiles at zoom z that touch Brooklyn's land. */
export async function areaTiles(z: number): Promise<[number, number][]> {
  const polys = await brooklyn()
  const { w, s, e, n } = bboxOf(polys)
  const [x0, y0] = lngLatToTile(w, n, z).map(Math.floor)
  const [x1, y1] = lngLatToTile(e, s, z).map(Math.floor)
  const out: [number, number][] = []
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const probes: LngLat[] = [
        [x + 0.5, y + 0.5],
        [x, y],
        [x + 1, y],
        [x, y + 1],
        [x + 1, y + 1],
      ].map(([tx, ty]) => tileToLngLat(tx, ty, z))
      const a = tileToLngLat(x, y, z)
      const b = tileToLngLat(x + 1, y + 1, z)
      const vertexInside = polys.some((p) =>
        p[0].some(([lng, lat]) => lng >= a[0] && lng < b[0] && lat <= a[1] && lat > b[1]),
      )
      if (vertexInside || probes.some((p) => inAny(p, polys))) out.push([x, y])
    }
  return out
}

/** Tiles at zoom z covering a lng/lat box. */
export function boxTiles(box: { w: number; s: number; e: number; n: number }, z: number): [number, number][] {
  const [x0, y0] = lngLatToTile(box.w, box.n, z).map(Math.floor)
  const [x1, y1] = lngLatToTile(box.e, box.s, z).map(Math.floor)
  const out: [number, number][] = []
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y])
  return out
}

/** Sample neighborhoods fetched at a higher zoom, in case residential streets only appear there. */
export const SAMPLE_BOXES: Record<string, { w: number; s: number; e: number; n: number }> = {
  'Park Slope': { w: -73.9964, s: 40.6578, e: -73.9623, n: 40.6898 },
  'Bay Ridge': { w: -74.04, s: 40.615, e: -74.015, n: 40.64 },
  'Bed-Stuy': { w: -73.96, s: 40.678, e: -73.925, n: 40.695 },
  'Marine Park': { w: -73.945, s: 40.595, e: -73.92, n: 40.615 },
}

/** Streets to follow round by round (Matt's known backups). */
export const WATCH_STREETS = ['Berkeley Place', 'Union Street', 'Plaza Street East', 'Plaza Street West']
