import type { FeatureCollection, LineString } from 'geojson'
import type { Dataset } from '../engine/types.ts'

let pending: Promise<Dataset> | null = null

/** Load the bundled Park Slope dataset once per session. The service worker caches it for offline use. */
export function loadDataset(): Promise<Dataset> {
  pending ??= fetch(`${import.meta.env.BASE_URL}data/parkslope.json`).then((r) => {
    if (!r.ok) throw new Error(`dataset ${r.status}`)
    return r.json() as Promise<Dataset>
  })
  return pending
}

/** Block-faces as GeoJSON lines; `offset` puts each line on its own curb (MapLibre offsets to the right of travel). */
export function blockFaceGeoJSON(ds: Dataset): FeatureCollection<LineString> {
  return {
    type: 'FeatureCollection',
    features: ds.blockFaces.map((b) => ({
      type: 'Feature',
      id: Number(b.id.slice(0, -1)) * 2 + (b.side === 'R' ? 1 : 0),
      properties: {
        id: b.id,
        name: b.name,
        from: b.from,
        to: b.to,
        side: b.side,
        offset: b.side === 'R' ? 1 : -1,
        status: b.disqualified === 'noData' ? 'noData' : b.disqualified ? 'disqualified' : 'viable',
        reason: b.disqualified ?? '',
        usableM: b.usableM,
        signs: b.signCount,
      },
      geometry: { type: 'LineString', coordinates: ds.segments[b.segment].nodes.map((i) => ds.nodes[i]) },
    })),
  }
}
