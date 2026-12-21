import { readFileSync } from 'node:fs'
import type { LngLat } from '../../src/engine/geo.ts'

/** Spike: DODGER_AREA=brooklyn|manhattan|queens|bronx|staten-island builds a whole borough (largest land ring). */
export const AREA = process.env.DODGER_AREA ?? ''
const AREA_BOROUGH: Record<string, [string, string]> = {
  brooklyn: ['Brooklyn', 'BK'],
  manhattan: ['Manhattan', 'MN'],
  queens: ['Queens', 'QN'],
  bronx: ['Bronx', 'BX'],
  'staten-island': ['Staten Island', 'SI'],
}
export const BOROUGH = AREA ? AREA_BOROUGH[AREA] : (['Brooklyn', 'BK'] as [string, string])
const areaRings: LngLat[][] | null = AREA
  ? JSON.parse(readFileSync(new URL(`./areas/${AREA}.json`, import.meta.url), 'utf8'))
  : null

/**
 * Park Slope and its neighbors: Prospect Heights, Gowanus, Carroll Gardens, Cobble Hill, Boerum Hill, South Slope
 * and Windsor Terrace. Edges: Atlantic Ave (north); Washington Ave, Eastern Pkwy, Prospect Park West and Prospect
 * Park Southwest (east); Caton Ave and McDonald Ave (south); Prospect Ave, Hamilton Ave and Hicks St (west).
 * Corners are OSM intersection nodes, so the edge streets run along the polygon edges and both their curbs count.
 * The polygon need not be convex.
 */
const PARK_SLOPE_AREA: LngLat[] = [
  [-73.997785, 40.691196], // Atlantic Ave & Hicks St
  [-73.992368, 40.689688], // Atlantic Ave & Court St
  [-73.989168, 40.688615], // Atlantic Ave & Smith St
  [-73.978392, 40.684426], // Atlantic Ave & 4th Ave
  [-73.967559, 40.681841], // Atlantic Ave & Vanderbilt Ave
  [-73.964394, 40.68105], // Atlantic Ave & Washington Ave
  [-73.962568, 40.671636], // Washington Ave & Eastern Pkwy
  [-73.968878, 40.672995], // Eastern Pkwy & Plaza St E (Grand Army Plaza)
  [-73.970423, 40.672646], // Plaza St W & Prospect Park West
  [-73.9801325, 40.6611752], // Prospect Park West & 15th St (Bartel-Pritchard Sq)
  [-73.974076, 40.657464], // Prospect Park Southwest & 16th St
  [-73.972473, 40.651521], // Prospect Park Southwest & Park Circle
  [-73.971396, 40.648258], // Caton Ave & Coney Island Ave
  [-73.980292, 40.647303], // Caton Ave & McDonald Ave
  [-73.981306, 40.652634], // McDonald Ave & Seeley St
  [-73.979513, 40.657479], // Prospect Ave & 10th Ave
  [-73.990511, 40.664141], // Prospect Ave & 5th Ave
  [-73.992735, 40.665464], // Prospect Ave & 4th Ave
  [-73.994854, 40.666855], // Hamilton Ave & Prospect Ave
  [-73.996472, 40.668877], // Hamilton Ave & 2nd Ave
  [-73.999111, 40.672356], // Hamilton Ave & Smith St
  [-73.999857, 40.674163], // Hamilton Ave & Court St
  [-74.003755, 40.678795], // Hamilton Ave & Hicks St
  [-74.001003, 40.68535], // Hicks St & Degraw St
]
export const BOUNDARY: LngLat[] = areaRings ? areaRings[0] : PARK_SLOPE_AREA

/**
 * Rough neighborhood centers, for the build report only: each sign or block counts toward the nearest one, and
 * anything inside the original Park Slope polygon counts as Park Slope.
 */
export const NEIGHBORHOODS: { name: string; at: LngLat }[] = [
  { name: 'Prospect Heights', at: [-73.9672, 40.6775] },
  { name: 'Boerum Hill', at: [-73.9845, 40.6862] },
  { name: 'Cobble Hill', at: [-73.9965, 40.6868] },
  { name: 'Carroll Gardens', at: [-73.9985, 40.6795] },
  { name: 'Gowanus', at: [-73.9895, 40.6765] },
  { name: 'South Slope', at: [-73.9868, 40.6625] },
  { name: 'Windsor Terrace', at: [-73.9768, 40.653] },
]

/** Park Slope as first covered: Flatbush Ave, Prospect Park West, 15th St, 4th Ave. Used by the build report. */
export const PARK_SLOPE: LngLat[] = [
  [-73.978061, 40.6848845],
  [-73.971046, 40.6752484],
  [-73.9704228, 40.6726464],
  [-73.9801325, 40.6611752],
  [-73.9916587, 40.6667075],
  [-73.9839, 40.67615],
]

/** Points this close to the boundary count as inside, so both curbs of the edge streets are included. */
export const EDGE_BUFFER_METERS = 25

/** Fetch radius beyond the boundary so walking/driving paths at the edges have context. */
export const PAD_METERS = 250

export const EPSG_2263 =
  '+proj=lcc +lat_0=40.1666666666667 +lon_0=-74 +lat_1=41.0333333333333 +lat_2=40.6666666666667 ' +
  '+x_0=300000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=us-ft +no_defs'

export const RAW_DIR = new URL(AREA ? `../../data/raw-${AREA}/` : '../../data/raw/', import.meta.url)
export const OUT_FILE = new URL(AREA ? `../../data/out-${AREA}/parkslope.json` : '../../public/data/parkslope.json', import.meta.url)
export const SCENE_FILE = new URL(
  AREA ? `../../data/out-${AREA}/parkslope-3d.json` : '../../public/data/parkslope-3d.json',
  import.meta.url,
)

export const SOURCES = {
  signs: 'https://data.cityofnewyork.us/resource/nfid-uabd.json',
  hydrants: 'https://data.cityofnewyork.us/resource/5bgh-vtsn.json',
  pluto: 'https://data.cityofnewyork.us/resource/64uk-42ks.json',
  trees: 'https://data.cityofnewyork.us/resource/uvpi-gqnh.json', // 2015 street tree census
  citibike: 'https://gbfs.citibikenyc.com/gbfs/en/station_information.json',
  overpass: [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  ],
}
