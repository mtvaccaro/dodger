import type { FeatureCollection, LineString } from 'geojson'
import { SPOT_M, TileStore, viewTileKeys } from '../data/tileStore.ts'
import type { LngLat } from '../engine/geo.ts'
import { tileKeysNear } from '../engine/tiles.ts'
import type { CameraIndex } from '../engine/cameras.ts'
import type { Dataset, Scene } from '../engine/types.ts'
import { applyMovedFaces } from './movedFaces.ts'
import { useParking } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'

const store = new TileStore()
let current: Promise<Dataset> | null = null
const listeners = new Set<(ds: Dataset) => void>()
let watching = false

/** Where the app needs streets: the parked car and home. */
function anchors(): LngLat[] {
  const out: LngLat[] = []
  const car = useParking.getState().car
  if (car) out.push(car.at)
  const home = usePrefs.getState().home
  if (home) out.push(home)
  return out
}

/** Load more tiles when the car or home moves somewhere new. */
function watchAnchors() {
  if (watching) return
  watching = true
  useParking.subscribe((s, prev) => {
    if (s.car && s.car.at !== prev.car?.at) void ensureArea([s.car.at]).catch(() => {})
  })
  usePrefs.subscribe((s, prev) => {
    if (s.home && s.home !== prev.home) void ensureArea([s.home]).catch(() => {})
  })
}

/**
 * The dataset around the car and home (all of it while coverage is small), loaded once and then grown as needed. The
 * service worker keeps the tiles for offline use.
 */
let movedChecked = false

export function loadDataset(): Promise<Dataset> {
  watchAnchors()
  if (!movedChecked) {
    movedChecked = true
    // Spots saved on a block side a rebuild renumbered move to its new number.
    void store.coverage().then(applyMovedFaces, () => (movedChecked = false))
  }
  current ??= ensureArea([]).catch((e) => {
    current = null
    throw e
  })
  return current
}

async function grow(extra: LngLat[], keys: string[] = []): Promise<Dataset> {
  const { ds, grew } = await store.ensure([...anchors(), ...extra], keys)
  if (grew) {
    current = Promise.resolve(ds)
    for (const l of listeners) l(ds)
  }
  return ds
}

/** Make sure the streets around these points (and the car and home) are loaded, enough to plan a route; resolves to the dataset. */
export function ensureArea(points: LngLat[]): Promise<Dataset> {
  return grow(points)
}

/**
 * Make sure the blocks right around a point the user acted on are loaded: a map tap, a GPS fix, a searched place. Quicker
 * than ensureArea, since it fetches a few tiles rather than a route's worth.
 */
export function ensureSpot(p: LngLat): Promise<Dataset> {
  return grow([], tileKeysNear([p], SPOT_M))
}

/** Whether blocks near this point are still on their way: show "loading" rather than "no block here" while true. */
export function streetsPending(p: LngLat): boolean {
  return store.needsTiles(p)
}

/** Load the streets in the map's view, if it's zoomed in enough to show blocks (viewTileKeys). */
export function ensureView(sw: LngLat, ne: LngLat, zoom: number): Promise<Dataset> | null {
  const keys = viewTileKeys(sw, ne, zoom)
  return keys ? grow([], keys) : null
}

/** Called with the new dataset whenever more tiles load. Returns the unsubscribe. */
/** The 3D scene for the streets loaded so far (src/data/tileStore.ts). Call after ensureArea for the drive. */
export function loadScene(): Promise<Scene> {
  return store.scene()
}

/** Suspected camera sites on the streets loaded so far (src/data/tileStore.ts), for the drive's heads-up. */
export function loadCameras(): Promise<CameraIndex> {
  return store.cameras()
}

export function onDatasetGrow(fn: (ds: Dataset) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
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
