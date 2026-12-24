import { PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'
import { simEvent } from '../dev/sim/bus.ts'
import {
  addTiles,
  LOAD_ALL_BYTES,
  emptyDataset,
  mergeScenes,
  shallowCopy,
  tileKeysInBox,
  tileKeysNear,
  type Coverage,
  type Tile,
  type TileEntry,
} from '../engine/tiles.ts'
import { markNoSweepAreas } from '../engine/noSweep.ts'
import { indexCameras, type CameraIndex, type CameraTile } from '../engine/cameras.ts'
import type { Dataset, Scene } from '../engine/types.ts'

/** Tiles within this distance of the car and home are loaded: routes planned on this disc match whole-borough ones. */
export const AREA_M = 2500
/**
 * Tiles within this distance of a point the user just acted on (a map tap, a GPS fix, a searched place): enough for the
 * block there and its neighbors, quick to fetch. The car and home get AREA_M once saved.
 */
export const SPOT_M = 600
/** From this zoom in, the map loads the streets in view as it moves: blocks are drawn from about here. */
export const VIEW_MIN_ZOOM = 13.5
/**
 * A view needing more tiles than this waits until it's zoomed in further. A phone's whole screen is about 28 tiles at
 * zoom 14 and 20 at the map's opening zoom (14.3).
 */
export const VIEW_MAX_TILES = 30

/** The tiles to load for a map showing the box from `sw` to `ne` at `zoom`, or null when it's too far out for blocks. */
export function viewTileKeys(sw: LngLat, ne: LngLat, zoom: number): string[] | null {
  if (zoom < VIEW_MIN_ZOOM) return null
  const keys = tileKeysInBox(sw, ne)
  return keys.length > VIEW_MAX_TILES ? null : keys
}

const base = () => `${import.meta.env.BASE_URL}data/`

async function getJSON<T>(url: string): Promise<T> {
  const t0 = performance.now()
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url} ${r.status}`)
  const out = (await r.json()) as T
  // The simulator's log: each file and how long it took to fetch and parse (main thread only; the worker has its own).
  if (__SIM__) simEvent('tile', { file: url.split('/data/')[1] ?? url, ms: Math.round(performance.now() - t0) })
  return out
}

/**
 * The dataset as tiles, fetched as needed. Used on the main thread (src/ui/dataset.ts) and in the router worker, which
 * each keep their own copy. Tiles only ever get added, and segment numbers never change, so a block, a saved spot or a
 * route means the same thing in both copies whatever each has loaded.
 */
export class TileStore {
  private cov: Promise<Coverage> | null = null
  private covNow: Coverage | null = null
  private ds: Dataset | null = null
  private loaded = new Set<string>()
  private fetching = new Map<string, Promise<Tile>>()

  coverage(): Promise<Coverage> {
    this.cov ??= getJSON<Coverage>(`${base()}coverage.json`).then(
      (c) => (this.covNow = c),
      (e) => {
        this.cov = null
        throw e
      },
    )
    return this.cov
  }

  /** Which tiles to have for these points and tile keys: all of them while coverage is small. */
  private wanted(cov: Coverage, points: LngLat[], extra: string[]): TileEntry[] {
    const total = cov.tiles.reduce((t, e) => t + e.bytes, 0)
    if (total <= LOAD_ALL_BYTES) return cov.tiles
    const pick = (keys: Set<string>) => cov.tiles.filter((t) => keys.has(t.key))
    const found = pick(new Set([...tileKeysNear(points, AREA_M), ...extra]))
    // Nothing to center on yet, or only points outside the covered area: a little around where the map opens
    // (MapView), which then loads whatever it's moved to.
    return found.length || this.ds ? found : pick(new Set(tileKeysNear([PARK_SLOPE_CENTER], SPOT_M)))
  }

  /**
   * Whether streets near this point are still to be fetched: Dodger has tiles within SPOT_M of it that aren't loaded
   * (or doesn't know yet which tiles exist). False means a missing block there is really missing.
   */
  needsTiles(p: LngLat): boolean {
    const cov = this.covNow
    if (!cov) return true
    if (cov.tiles.reduce((t, e) => t + e.bytes, 0) <= LOAD_ALL_BYTES) return !this.ds
    const keys = new Set(tileKeysNear([p], SPOT_M))
    return cov.tiles.some((t) => keys.has(t.key) && !this.loaded.has(t.key))
  }

  private bundle: Promise<Tile[]> | null = null
  private fetchBundle(file: string): Promise<Tile[]> {
    this.bundle ??= getJSON<Tile[]>(`${base()}tiles/${file}`).catch((e) => {
      this.bundle = null
      throw e
    })
    return this.bundle
  }

  private fetchTile(e: TileEntry): Promise<Tile> {
    let p = this.fetching.get(e.key)
    if (!p) {
      p = getJSON<Tile>(`${base()}tiles/${e.file}`)
      this.fetching.set(e.key, p)
      p.catch(() => this.fetching.delete(e.key))
    }
    return p
  }

  /**
   * Make sure the tiles around these points (AREA_M) and the tiles named in `extra` are loaded. `grew` says the dataset
   * is a new object with more in it. A tile that can't be fetched (offline, never seen) is left out; it fails only when
   * nothing at all could load.
   */
  async ensure(points: LngLat[], extra: string[] = []): Promise<{ ds: Dataset; grew: boolean }> {
    const cov = await this.coverage()
    const missing = this.wanted(cov, points, extra).filter((e) => !this.loaded.has(e.key))
    const results: PromiseSettledResult<Tile>[] =
      cov.bundle && missing.length === cov.tiles.length
        ? await this.fetchBundle(cov.bundle).then(
            (tiles) => tiles.map((value) => ({ status: 'fulfilled', value })),
            (reason) => [{ status: 'rejected', reason }],
          )
        : await Promise.allSettled(missing.map((e) => this.fetchTile(e)))
    // Another call may have added some of these while this one waited.
    const fresh = results.flatMap((r) => (r.status === 'fulfilled' && !this.loaded.has(r.value.key) ? [r.value] : []))
    if (!fresh.length) {
      if (this.ds) return { ds: this.ds, grew: false }
      const err = results.find((r) => r.status === 'rejected')
      throw new Error(`dataset: no tiles loaded${err ? ` (${String(err.reason)})` : ''}`)
    }
    const next = this.ds ? shallowCopy(this.ds) : emptyDataset(cov)
    addTiles(next, fresh)
    // Blocks with no rules on file in areas with no sweeping become long stays; worked out again as the area grows.
    markNoSweepAreas(next)
    for (const t of fresh) this.loaded.add(t.key)
    this.ds = next
    return { ds: next, grew: true }
  }

  private sceneTiles = new Map<string, Promise<Scene>>()

  /**
   * The 3D scene (buildings, trees, hydrants) for the tiles loaded so far: the drive view's streets. A scene tile that
   * can't be fetched is left out, so the drive still runs with fewer buildings.
   */
  async scene(): Promise<Scene> {
    const cov = await this.coverage()
    const tiles = (cov.scene ?? []).filter((e) => this.loaded.has(e.key))
    const got = await Promise.allSettled(
      tiles.map((e) => {
        let p = this.sceneTiles.get(e.key)
        if (!p) {
          p = getJSON<Scene>(`${base()}scene/${e.file}`)
          this.sceneTiles.set(e.key, p)
          p.catch(() => this.sceneTiles.delete(e.key))
        }
        return p
      }),
    )
    return mergeScenes(got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
  }

  private cameraTiles = new Map<string, Promise<CameraTile>>()

  /**
   * Suspected camera sites on the streets loaded so far, for the drive's heads-up (src/engine/cameras.ts). Only tiles
   * with a site have a file; one that can't be fetched is left out, so the drive goes on with fewer heads-ups.
   */
  async cameras(): Promise<CameraIndex> {
    const cov = await this.coverage()
    const tiles = (cov.cameras ?? []).filter((e) => this.loaded.has(e.key))
    const got = await Promise.allSettled(
      tiles.map((e) => {
        let p = this.cameraTiles.get(e.key)
        if (!p) {
          p = getJSON<CameraTile>(`${base()}cameras/${e.file}`)
          this.cameraTiles.set(e.key, p)
          p.catch(() => this.cameraTiles.delete(e.key))
        }
        return p
      }),
    )
    return indexCameras(got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
  }
}
