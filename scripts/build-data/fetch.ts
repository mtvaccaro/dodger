import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { AREAS, PAD_METERS, RAW_DIR, SOURCES, type Area } from './config.ts'
import { bbox, lngLatToStatePlane } from './geo.ts'

const UA = { 'User-Agent': 'dodger-build-data' }

/** Read data/raw/<name>, or load and save it. `name` may start with a borough folder ("queens/signs.json"). */
async function cached<T>(name: string, load: () => Promise<T>, refresh: boolean): Promise<T> {
  const file = `${fileURLToPath(RAW_DIR)}${name}`
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true })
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

/** One borough's raw data, cached under data/raw/<borough>/ so a failed run picks up where it stopped. */
async function fetchArea(area: Area, refresh: boolean) {
  const [w, s, e, n] = bbox(area.rings.flat(), PAD_METERS)
  const [x0, y0] = lngLatToStatePlane([w, s])
  const [x1, y1] = lngLatToStatePlane([e, n])
  const xMin = Math.floor(Math.min(x0, x1))
  const xMax = Math.ceil(Math.max(x0, x1))
  const yMin = Math.floor(Math.min(y0, y1))
  const yMax = Math.ceil(Math.max(y0, y1))
  const dir = `${area.id}/`

  const signs = await cached<RawSign[]>(
    `${dir}signs.json`,
    () =>
      socrata<RawSign>(
        SOURCES.signs,
        `borough='${area.signs}' AND record_type='Current' AND sign_x_coord between ${xMin} and ${xMax} AND sign_y_coord between ${yMin} and ${yMax}`,
      ),
    refresh,
  )

  const hydrants = await cached<Record<string, string>[]>(
    `${dir}hydrants.json`,
    () => socrata(SOURCES.hydrants, `latitude between ${s} and ${n} AND longitude between ${w} and ${e}`),
    refresh,
  )

  const pluto = await cached<PlutoLot[]>(
    `${dir}pluto.json`,
    () =>
      socrata(
        `${SOURCES.pluto}`,
        `borough='${area.pluto}' AND latitude between ${s} and ${n} AND longitude between ${w} and ${e}`,
        'address,unitsres,latitude,longitude,bldgclass,numfloors,numbldgs,lotfront,lotdepth,bldgfront,bldgdepth',
      ),
    refresh,
  )

  const trees = await cached<RawTree[]>(
    `${dir}trees-v2.json`,
    () =>
      socrata(
        SOURCES.trees,
        `status='Alive' AND latitude between ${s} and ${n} AND longitude between ${w} and ${e}`,
        'tree_dbh,spc_common,latitude,longitude',
      ),
    refresh,
  )

  // A whole borough times Overpass out, so fetch its box as osmTiles x osmTiles pieces (OSM_TILES overrides), each
  // saved as it comes in, and merge them by element id.
  const N = Number(process.env.OSM_TILES ?? area.osmTiles)
  const osm = await cached<{ elements: OsmElement[] }>(
    `${dir}osm.json`,
    async () => {
      const seen = new Map<string, OsmElement>()
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          const box = `${s + ((n - s) * i) / N},${w + ((e - w) * j) / N},${s + ((n - s) * (i + 1)) / N},${w + ((e - w) * (j + 1)) / N}`
          const query = `[out:json][timeout:300];
(
  way["highway"~"^(primary|secondary|tertiary|residential|unclassified|living_street)$"](${box});
  way["highway"~"^(footway|pedestrian|path|steps)$"](${box});
);
(._;>;);
out body;`
          const tileFile = `${fileURLToPath(RAW_DIR)}${dir}osm-tile-${N}-${i}-${j}.json`
          let got: { elements: OsmElement[] } | null =
            !refresh && existsSync(tileFile) ? JSON.parse(readFileSync(tileFile, 'utf8')) : null
          for (let round = 0; !got && round < 6; round++) {
            for (const url of SOURCES.overpass) {
              try {
                got = await getJson(url, { method: 'POST', body: new URLSearchParams({ data: query }) })
                break
              } catch (err) {
                console.warn(`overpass ${url} ${area.id} box ${i},${j} failed: ${String(err).slice(0, 80)}`)
              }
            }
            if (!got) await new Promise((r) => setTimeout(r, 30_000 * (round + 1)))
          }
          if (!got) throw new Error(`overpass: ${area.id} box ${i},${j} failed on every mirror`)
          writeFileSync(tileFile, JSON.stringify(got))
          for (const el of got.elements) seen.set(`${el.type}${el.id}`, el)
          console.log(`osm ${area.id} box ${i},${j}: ${got.elements.length} elements, ${seen.size} in all`)
        }
      return { elements: [...seen.values()] }
    },
    refresh,
  )
  return { signs, hydrants, pluto, trees, osm: osm.elements }
}

/** Unique by `key`, first one kept: the boroughs' boxes overlap, so hydrants, trees and OSM come in twice at the seams. */
function unique<T>(items: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>()
  return items.filter((x) => {
    const k = key(x)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** Every covered borough's raw data, joined. Boroughs fetch one after another, to go easy on Overpass. */
export async function fetchAll(refresh = false) {
  const parts = []
  for (const area of AREAS) parts.push(await fetchArea(area, refresh))
  const citibike = await cached<{
    data: { stations: { station_id: string; name: string; lat: number; lon: number; capacity: number }[] }
  }>('citibike.json', () => getJson(SOURCES.citibike), refresh)
  const at = (x: { latitude?: string; longitude?: string }) => `${x.latitude},${x.longitude}`
  return {
    signs: parts.flatMap((p) => p.signs),
    hydrants: unique(
      parts.flatMap((p) => p.hydrants),
      at,
    ),
    pluto: parts.flatMap((p) => p.pluto),
    trees: unique(
      parts.flatMap((p) => p.trees),
      at,
    ),
    citibike: citibike.data.stations,
    osm: unique(
      parts.flatMap((p) => p.osm),
      (el) => `${el.type}${el.id}`,
    ),
  }
}
