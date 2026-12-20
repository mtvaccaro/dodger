import type { FeatureCollection, LineString } from 'geojson'
import type { LngLat } from '../engine/geo.ts'
import type { Dataset } from '../engine/types.ts'

let pending: Promise<Dataset> | null = null

/** Load the bundled dataset (Park Slope and its neighbors) once per session. The service worker caches it for offline use. */
export function loadDataset(): Promise<Dataset> {
  pending ??= fetch(`${import.meta.env.BASE_URL}data/parkslope.json`).then((r) => {
    if (!r.ok) throw new Error(`dataset ${r.status}`)
    return r.json() as Promise<Dataset>
  })
  return pending
}

/** `dashed`: a curb whose rules aren't known, drawn as a dashed line so it reads as unknown rather than empty. */
export type FaceStyle = { color: string; width?: number; opacity?: number; label?: string; dashed?: boolean }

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
        dashed: !!s.dashed,
      },
      geometry: { type: 'LineString', coordinates: ds.segments[b.segment].nodes.map((i) => ds.nodes[i]) },
    })
  }
  return { type: 'FeatureCollection', features }
}

/** Halfway along a block-face's street segment, for placing a label on it. */
/** Which side of the street a curb is on, by compass: "north side". */
export function curbCompass(ds: Dataset, face: { segment: number; side: 'L' | 'R' }): string {
  const sg = ds.segments[face.segment]
  const a = ds.nodes[sg.nodes[0]]
  const b = ds.nodes[sg.nodes.at(-1)!]
  const dx = (b[0] - a[0]) * 84_300
  const dy = (b[1] - a[1]) * 110_540
  // The left-hand normal of the direction of travel, flipped for the right curb.
  const k = face.side === 'L' ? 1 : -1
  const [nx, ny] = [-dy * k, dx * k]
  return Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'east' : 'west') : ny > 0 ? 'north' : 'south'
}

export function faceMidpoint(ds: Dataset, segmentId: number): LngLat {
  const pts = ds.segments[segmentId].nodes.map((n) => ds.nodes[n])
  const len = (a: LngLat, b: LngLat) => Math.hypot((b[0] - a[0]) * 0.76, b[1] - a[1])
  const total = pts.slice(1).reduce((t, p, i) => t + len(pts[i], p), 0)
  let left = total / 2
  for (let i = 1; i < pts.length; i++) {
    const l = len(pts[i - 1], pts[i])
    if (l >= left && l > 0) {
      const t = left / l
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]
    }
    left -= l
  }
  return pts[0]
}
