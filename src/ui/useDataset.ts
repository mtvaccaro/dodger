import { useEffect, useMemo, useState } from 'react'
import { Calendar } from '../engine/calendar.ts'
import type { LngLat } from '../engine/geo.ts'
import type { Dataset } from '../engine/types.ts'
import {
  buildWalkGraph,
  computeWalkZones,
  type PaintedBlocks,
  type WalkInfo,
  type ZoneLimits,
} from '../engine/zones.ts'
import { usePrefs } from '../store/prefs.ts'
import { loadDataset } from './dataset.ts'

export function useDataset(): Dataset | null {
  const [ds, setDs] = useState<Dataset | null>(null)
  useEffect(() => {
    let live = true
    loadDataset().then((d) => live && setDs(d))
    return () => {
      live = false
    }
  }, [])
  return ds
}

const NO_PAINT: PaintedBlocks = {}

export function useWalkZones(
  ds: Dataset | null,
  home: LngLat | null,
  zones: ZoneLimits,
  painted: PaintedBlocks | null = NO_PAINT,
): Map<string, WalkInfo> | null {
  const graph = useMemo(() => (ds ? buildWalkGraph(ds) : null), [ds])
  return useMemo(
    () => (ds && graph && home ? computeWalkZones(ds, home, zones, graph, painted) : null),
    [ds, graph, home, zones, painted],
  )
}

export function useCalendar(): Calendar {
  const schoolHolidays = usePrefs((p) => p.schoolHolidays)
  const edits = usePrefs((p) => p.calendarEdits)
  return useMemo(() => new Calendar({ schoolHolidays, edits }), [schoolHolidays, edits])
}
