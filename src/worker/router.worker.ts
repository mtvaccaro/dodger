import { paintedBlocksFor } from '../engine/cells.ts'
/// <reference lib="webworker" />
import { Calendar } from '../engine/calendar.ts'
import { buildDriveGraph, planRoute, type DriveGraph } from '../engine/router.ts'
import type { Dataset } from '../engine/types.ts'
import { buildWalkGraph, computeWalkZones, type WalkGraph, type WalkInfo } from '../engine/zones.ts'
import type { PlanRequest, PlanResponse } from './protocol.ts'

let ready: Promise<{ ds: Dataset; walkGraph: WalkGraph; driveGraph: DriveGraph }> | null = null
const zoneCache = new Map<string, Map<string, WalkInfo>>()

function load() {
  ready ??= fetch(`${import.meta.env.BASE_URL}data/parkslope.json`)
    .then((r) => r.json() as Promise<Dataset>)
    .then((ds) => ({ ds, walkGraph: buildWalkGraph(ds), driveGraph: buildDriveGraph(ds) }))
  return ready
}

self.onmessage = async (e: MessageEvent<PlanRequest>) => {
  const req = e.data
  try {
    const t0 = performance.now()
    const { ds, walkGraph, driveGraph } = await load()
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
