import type { LngLat } from '../../src/engine/geo.ts'

/** Park Slope: Flatbush Ave (north), Prospect Park West (east), 15th St (south), 4th Ave (west). */
/** Corners are the OSM intersection nodes, so the edge streets run along the polygon edges. */
export const BOUNDARY: LngLat[] = [
  [-73.978061, 40.6848845], // Flatbush Ave & 4th Ave
  [-73.971046, 40.6752484], // Flatbush Ave & Plaza St W (Grand Army Plaza)
  [-73.9704228, 40.6726464], // Plaza St W & Prospect Park West
  [-73.9801325, 40.6611752], // Prospect Park West & 15th St (Bartel-Pritchard Sq)
  [-73.9916587, 40.6667075], // 4th Ave & 15th St
  [-73.9839, 40.67615], // 4th Ave & Carroll St, where 4th Avenue bends
]

/** Grow the polygon by this much so both curbs of the edge streets are included. */
export const EDGE_BUFFER_METERS = 25

/** Fetch radius beyond the boundary so walking/driving paths at the edges have context. */
export const PAD_METERS = 250

export const EPSG_2263 =
  '+proj=lcc +lat_0=40.1666666666667 +lon_0=-74 +lat_1=41.0333333333333 +lat_2=40.6666666666667 ' +
  '+x_0=300000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=us-ft +no_defs'

export const RAW_DIR = new URL('../../data/raw/', import.meta.url)
export const OUT_FILE = new URL('../../public/data/parkslope.json', import.meta.url)
export const SCENE_FILE = new URL('../../public/data/parkslope-3d.json', import.meta.url)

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
