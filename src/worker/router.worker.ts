import { paintedBlocksFor } from '../engine/cells.ts'
/// <reference lib="webworker" />
import { Calendar } from '../engine/calendar.ts'
import { buildDriveGraph, planRoute, type DriveGraph } from '../engine/router.ts'
import type { LngLat } from '../engine/geo.ts'
import type { Dataset } from '../engine/types.ts'
import { TileStore } from '../data/tileStore.ts'
import { buildWalkGraph, computeWalkZones, type WalkGraph, type WalkInfo } from '../engine/zones.ts'
import type { PlanRequest, PlanResponse, WarmRequest } from './protocol.ts'

const store = new TileStore()
let state: { ds: Dataset; walkGraph: WalkGraph; driveGraph: DriveGraph } | null = null
const zoneCache = new Map<string, Map<string, WalkInfo>>()

/** The streets around home and the start, with graphs rebuilt whenever more tiles load. */
async function load(points: LngLat[]) {
  const { ds, grew } = await store.ensure(points)
  if (grew || !state) {
    state = { ds, walkGraph: buildWalkGraph(ds), driveGraph: buildDriveGraph(ds) }
    zoneCache.clear()
  }
  return state
}

self.onmessage = async (e: MessageEvent<PlanRequest | WarmRequest>) => {
  if ('warm' in e.data) {
    await load(e.data.warm).catch(() => {})
    return
  }
  const req = e.data
  try {
    const t0 = performance.now()
    const { ds, walkGraph, driveGraph } = await load([req.home, req.params.start])
    const key = JSON.stringify([req.home, req.zones, req.paintedCells])
    let walk = zoneCache.get(key)
    if (!walk) {
      walk = computeWalkZones(ds, req.home, req.zones, walkGraph, paintedBlocksFor(ds, req.paintedCells))
      zoneCache.set(key, walk)
    }
    const cal = new Calendar({ schoolHolidays: req.schoolHolidays, edits: req.calendarEdits })
    const route = planRoute(ds, walk, cal, req.params, driveGraph)
    self.postMessage({ id: req.id, route, ms: performance.now() - t0 } satisfies PlanResponse)
  } catch (err) {
    self.postMessage({ id: req.id, error: String(err) } satisfies PlanResponse)
  }
}
