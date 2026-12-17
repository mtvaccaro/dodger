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

export type FaceStyle = { color: string; width?: number; opacity?: number; label?: string }

/**
 * Block-faces as GeoJSON lines, styled by `style` (return null to hide a face).
 * `offset` puts each line on its own curb: MapLibre offsets to the right of the line's direction.
 */
export function blockFaceGeoJSON(ds: Dataset, style: (id: string) => FaceStyle | null): FeatureCollection<LineString> {
  const features: FeatureCollection<LineString>['features'] = []
  for (const b of ds.blockFaces) {
    const s = style(b.id)
    if (!s) continue
    features.push({
      type: 'Feature',
      properties: {
        id: b.id,
        offset: b.side === 'R' ? 1 : -1,
        color: s.color,
        width: s.width ?? 1,
        opacity: s.opacity ?? 1,
      },
      geometry: { type: 'LineString', coordinates: ds.segments[b.segment].nodes.map((i) => ds.nodes[i]) },
    })
  }
  return { type: 'FeatureCollection', features }
}
