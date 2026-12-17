import type { LngLat } from '../engine/geo.ts'
import { type Bounds, dedupePlaces, inBounds, type Place } from '../engine/places.ts'

/**
 * Address and place search with no API key:
 * - NYC GeoSearch (the city's Pelias, geosearch.planninglabs.nyc): every NYC address point, plus named venues.
 * - Photon (photon.komoot.io): OpenStreetMap places such as shops, cafés and parks.
 * Both allow typing-as-you-go and calls straight from the browser. Cross streets are matched on the device instead
 * (src/engine/places.ts), since neither service knows them.
 */
const GEOSEARCH = 'https://geosearch.planninglabs.nyc/v2/autocomplete'
const PHOTON = 'https://photon.komoot.io/api/'

const cache = new Map<string, Place[]>()

/** Results from both services inside `bounds`, best first. Throws when neither answered (offline, say). */
export async function searchOnline(query: string, bounds: Bounds, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim()
  const key = `${q.toLowerCase()}|${bounds.minLng},${bounds.minLat}`
  const hit = cache.get(key)
  if (hit) return hit
  const [gs, ph] = await Promise.allSettled([geosearch(q, bounds, signal), photon(q, bounds, signal)])
  if (gs.status === 'rejected' && ph.status === 'rejected') throw gs.reason
  const addresses = gs.status === 'fulfilled' ? gs.value : []
  const places = ph.status === 'fulfilled' ? ph.value : []
  // "206 berk…" is an address; "food coop" is a place.
  const list = /^\d/.test(q) ? [...addresses, ...places] : [...places, ...addresses]
  const out = dedupePlaces(list.filter((p) => inBounds(bounds, p.at))).slice(0, 6)
  cache.set(key, out)
  return out
}

async function geosearch(q: string, b: Bounds, signal?: AbortSignal): Promise<Place[]> {
  const center = centerOf(b)
  const url =
    `${GEOSEARCH}?text=${encodeURIComponent(q)}` +
    `&boundary.rect.min_lon=${b.minLng}&boundary.rect.min_lat=${b.minLat}` +
    `&boundary.rect.max_lon=${b.maxLng}&boundary.rect.max_lat=${b.maxLat}` +
    `&focus.point.lon=${center[0]}&focus.point.lat=${center[1]}`
  const r = await fetch(url, { signal })
  if (!r.ok) throw new Error(`geosearch ${r.status}`)
  const data = (await r.json()) as {
    features: {
      geometry: { coordinates: LngLat }
      properties: { gid: string; name?: string; housenumber?: string; neighbourhood?: string; borough?: string }
    }[]
  }
  return data.features.map((f) => {
    const p = f.properties
    return {
      id: `gs:${p.gid}`,
      title: titleCase(p.name ?? ''),
      subtitle: [p.neighbourhood, p.borough].filter(Boolean).join(', '),
      at: f.geometry.coordinates,
      kind: p.housenumber ? 'address' : 'place',
    }
  })
}

async function photon(q: string, b: Bounds, signal?: AbortSignal): Promise<Place[]> {
  const center = centerOf(b)
  const url =
    `${PHOTON}?q=${encodeURIComponent(q)}&limit=6&lang=en` +
    `&bbox=${b.minLng},${b.minLat},${b.maxLng},${b.maxLat}&lon=${center[0]}&lat=${center[1]}`
  const r = await fetch(url, { signal })
  if (!r.ok) throw new Error(`photon ${r.status}`)
  const data = (await r.json()) as {
    features: {
      geometry: { coordinates: LngLat }
      properties: {
        osm_type: string
        osm_id: number
        name?: string
        housenumber?: string
        street?: string
        district?: string
        locality?: string
        city?: string
      }
    }[]
  }
  return data.features.flatMap((f): Place[] => {
    const p = f.properties
    const street = [p.housenumber, p.street].filter(Boolean).join(' ')
    const title = p.name ?? street
    if (!title) return []
    const area = p.district ?? p.locality ?? p.city
    return [
      {
        id: `osm:${p.osm_type}${p.osm_id}`,
        title,
        subtitle: [p.name ? street : '', area].filter(Boolean).join(', '),
        at: f.geometry.coordinates,
        kind: p.name ? 'place' : 'address',
      },
    ]
  })
}

function centerOf(b: Bounds): LngLat {
  return [(b.minLng + b.maxLng) / 2, (b.minLat + b.maxLat) / 2]
}

/** "206 BERKELEY PLACE" → "206 Berkeley Place"; "7TH AVENUE" → "7th Avenue". */
export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, pre: string, c: string) => pre + c.toUpperCase())
}
