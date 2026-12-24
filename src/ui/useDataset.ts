import { paintedBlocksFor, type PaintedCells } from '../engine/cells.ts'
import { useEffect, useMemo, useState } from 'react'
import { Calendar } from '../engine/calendar.ts'
import type { LngLat } from '../engine/geo.ts'
import type { Dataset } from '../engine/types.ts'
import { buildWalkGraph, computeWalkZones, type WalkInfo, type ZoneLimits } from '../engine/zones.ts'
import { usePrefs } from '../store/prefs.ts'
import { useParking } from '../store/parking.ts'
import { loadDataset, onDatasetGrow } from './dataset.ts'
import { warmRouter } from './planner.ts'

export function useDataset(): Dataset | null {
  const [ds, setDs] = useState<Dataset | null>(null)
  useEffect(() => {
    let live = true
    const load = () =>
      loadDataset().then(
        (d) => {
          if (!live) return
          setDs(d)
          const { home } = usePrefs.getState()
          const car = useParking.getState().car
          if (home) warmRouter(car ? [home, car.at] : [home])
        },
        // No street data yet (offline before it was ever cached): try again when the connection comes back.
        () => live && window.addEventListener('online', load, { once: true }),
      )
    load()
    const off = onDatasetGrow((d) => live && setDs(d))
    return () => {
      live = false
      window.removeEventListener('online', load)
      off()
    }
  }, [])
  return ds
}

export function useWalkZones(
  ds: Dataset | null,
  home: LngLat | null,
  zones: ZoneLimits,
  paintedCells: PaintedCells | null = null,
): Map<string, WalkInfo> | null {
  const graph = useMemo(() => (ds ? buildWalkGraph(ds) : null), [ds])
  return useMemo(
    () => (ds && graph && home ? computeWalkZones(ds, home, zones, graph, paintedBlocksFor(ds, paintedCells)) : null),
    [ds, graph, home, zones, paintedCells],
  )
}

export function useCalendar(): Calendar {
  const edits = usePrefs((p) => p.calendarEdits)
  return useMemo(() => new Calendar({ schoolHolidays: true, edits }), [edits])
}
