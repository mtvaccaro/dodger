import { PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'
import {
  addTiles,
  LOAD_ALL_BYTES,
  emptyDataset,
  mergeScenes,
  shallowCopy,
  tileKeysNear,
  type Coverage,
  type Tile,
  type TileEntry,
} from '../engine/tiles.ts'
import { markNoSweepAreas } from '../engine/noSweep.ts'
import type { Dataset, Scene } from '../engine/types.ts'

/** Tiles within this distance of the car and home are loaded: routes planned on this disc match whole-borough ones. */
export const AREA_M = 2500

const base = () => `${import.meta.env.BASE_URL}data/`

async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url} ${r.status}`)
  return r.json() as Promise<T>
}

/**
 * The dataset as tiles, fetched as needed. Used on the main thread (src/ui/dataset.ts) and in the router worker, which
 * each keep their own copy. Tiles only ever get added, and segment numbers never change, so a block, a saved spot or a
 * route means the same thing in both copies whatever each has loaded.
 */
export class TileStore {
  private cov: Promise<Coverage> | null = null
  private ds: Dataset | null = null
  private loaded = new Set<string>()
  private fetching = new Map<string, Promise<Tile>>()

  coverage(): Promise<Coverage> {
    this.cov ??= getJSON<Coverage>(`${base()}coverage.json`).catch((e) => {
      this.cov = null
      throw e
    })
    return this.cov
  }

  /** Which tiles to have for these points: all of them while coverage is small. */
  private wanted(cov: Coverage, points: LngLat[]): TileEntry[] {
    const total = cov.tiles.reduce((t, e) => t + e.bytes, 0)
    if (total <= LOAD_ALL_BYTES) return cov.tiles
    const near = (at: LngLat[]) => {
      const keys = new Set(tileKeysNear(at, AREA_M))
      return cov.tiles.filter((t) => keys.has(t.key))
    }
    const found = points.length ? near(points) : []
    // Nothing to center on yet, or only points outside the covered area: where the map opens (MapView).
    return found.length || this.ds ? found : near([PARK_SLOPE_CENTER])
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
   * Make sure the tiles around these points are loaded. `grew` says the dataset is a new object with more in it. A
   * tile that can't be fetched (offline, never seen) is left out; it fails only when nothing at all could load.
   */
  async ensure(points: LngLat[]): Promise<{ ds: Dataset; grew: boolean }> {
    const cov = await this.coverage()
    const missing = this.wanted(cov, points).filter((e) => !this.loaded.has(e.key))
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
}
