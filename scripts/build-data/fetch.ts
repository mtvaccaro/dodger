import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BOROUGH, BOUNDARY, PAD_METERS, RAW_DIR, SOURCES } from './config.ts'
import { bbox, lngLatToStatePlane } from './geo.ts'

const UA = { 'User-Agent': 'dodger-build-data' }

async function cached<T>(name: string, load: () => Promise<T>, refresh: boolean): Promise<T> {
  const dir = fileURLToPath(RAW_DIR)
  mkdirSync(dir, { recursive: true })
  const file = `${dir}${name}`
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as T
  console.log(`fetching ${name}…`)
  const data = await load()
  writeFileSync(file, JSON.stringify(data))
  return data
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { ...UA, ...init?.headers } })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
  return (await res.json()) as T
}

/** Page through a Socrata endpoint. */
async function socrata<T>(base: string, where: string, select?: string): Promise<T[]> {
  const rows: T[] = []
  const pageSize = 50_000
  for (let offset = 0; ; offset += pageSize) {
    const q = new URLSearchParams({ $where: where, $limit: String(pageSize), $offset: String(offset), $order: ':id' })
    if (select) q.set('$select', select)
    const page = await getJson<T[]>(`${base}?${q}`)
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

export type RawSign = {
  order_number: string
  record_type: string
  on_street: string
  from_street?: string
  to_street?: string
  side_of_street?: string
  sign_code?: string
  sign_description?: string
  distance_from_intersection?: string
  arrow_direction?: string
  sign_x_coord?: string
  sign_y_coord?: string
}

export type PlutoLot = {
  address?: string
  unitsres?: string
  latitude?: string
  longitude?: string
  bldgclass?: string
  numfloors?: string
  numbldgs?: string
  lotfront?: string
  lotdepth?: string
  bldgfront?: string
  bldgdepth?: string
}

/** A street tree: trunk diameter at breast height, in inches. */
export type RawTree = { tree_dbh?: string; spc_common?: string; latitude?: string; longitude?: string }

export type OsmElement =
  | { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
  | { type: 'way'; id: number; nodes: number[]; tags?: Record<string, string> }

export async function fetchAll(refresh = false) {
  const [w, s, e, n] = bbox(BOUNDARY, PAD_METERS)
  const [x0, y0] = lngLatToStatePlane([w, s])
  const [x1, y1] = lngLatToStatePlane([e, n])
  const xMin = Math.floor(Math.min(x0, x1))
  const xMax = Math.ceil(Math.max(x0, x1))
  const yMin = Math.floor(Math.min(y0, y1))
  const yMax = Math.ceil(Math.max(y0, y1))

  const signs = await cached<RawSign[]>(
    'signs.json',
    () =>
      socrata<RawSign>(
        SOURCES.signs,
        `borough='${BOROUGH[0]}' AND record_type='Current' AND sign_x_coord between ${xMin} and ${xMax} AND sign_y_coord between ${yMin} and ${yMax}`,
      ),
    refresh,
  )

  const hydrants = await cached<Record<string, string>[]>(
    'hydrants.json',
    () => socrata(SOURCES.hydrants, `latitude between ${s} and ${n} AND longitude between ${w} and ${e}`),
    refresh,
  )

  const pluto = await cached<PlutoLot[]>(
    'pluto.json',
    () =>
      socrata(
        `${SOURCES.pluto}`,
        `borough='${BOROUGH[1]}' AND latitude between ${s} and ${n} AND longitude between ${w} and ${e}`,
        'address,unitsres,latitude,longitude,bldgclass,numfloors,numbldgs,lotfront,lotdepth,bldgfront,bldgdepth',
      ),
    refresh,
  )

  const trees = await cached<RawTree[]>(
    'trees-v2.json',
    () =>
      socrata(
        SOURCES.trees,
        `status='Alive' AND latitude between ${s} and ${n} AND longitude between ${w} and ${e}`,
        'tree_dbh,spc_common,latitude,longitude',
      ),
    refresh,
  )

  const citibike = await cached<{
    data: { stations: { station_id: string; name: string; lat: number; lon: number; capacity: number }[] }
  }>('citibike.json', () => getJson(SOURCES.citibike), refresh)

  // Spike: Overpass times out on a whole borough, so fetch in tiles and merge by element id.
  const N = Number(process.env.OSM_TILES ?? 1)
  const osm = await cached<{ elements: OsmElement[] }>(
    'osm.json',
    async () => {
      const seen = new Map<string, OsmElement>()
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          const ts = s + ((n - s) * i) / N
          const tn = s + ((n - s) * (i + 1)) / N
          const tw = w + ((e - w) * j) / N
          const te = w + ((e - w) * (j + 1)) / N
          const box = `${ts},${tw},${tn},${te}`
          const query = `[out:json][timeout:300];
(
  way["highway"~"^(primary|secondary|tertiary|residential|unclassified|living_street)$"](${box});
  way["highway"~"^(footway|pedestrian|path|steps)$"](${box});
);
(._;>;);
out body;`
          const tileFile = `${fileURLToPath(RAW_DIR)}osm-tile-${N}-${i}-${j}.json`
          let got: { elements: OsmElement[] } | null = existsSync(tileFile) ? JSON.parse(readFileSync(tileFile, 'utf8')) : null
          const mirrors = process.env.OVERPASS_FIRST
            ? [...SOURCES.overpass.slice(Number(process.env.OVERPASS_FIRST)), ...SOURCES.overpass.slice(0, Number(process.env.OVERPASS_FIRST))]
            : SOURCES.overpass
          for (let round = 0; !got && round < 8; round++) {
            for (const url of mirrors) {
              try {
                got = await getJson(url, { method: 'POST', body: new URLSearchParams({ data: query }) })
                break
              } catch (err) {
                console.warn(`overpass ${url} tile ${i},${j} round ${round} failed: ${String(err).slice(0, 80)}`)
              }
            }
            if (!got) await new Promise((r) => setTimeout(r, 30_000 * (round + 1)))
          }
          if (!got) throw new Error(`tile ${i},${j} failed`)
          writeFileSync(tileFile, JSON.stringify(got))
          for (const el of got.elements) seen.set(`${el.type}${el.id}`, el)
          console.log(`osm tile ${i},${j}: ${got.elements.length} elements, ${seen.size} total`)
        }
      return { elements: [...seen.values()] }
    },
    refresh,
  )

  return { signs, hydrants, pluto, trees, citibike: citibike.data.stations, osm: osm.elements }
}
