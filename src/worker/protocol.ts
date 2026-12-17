import type { CalendarEdits } from '../engine/calendar.ts'
import type { LngLat } from '../engine/geo.ts'
import type { Route, RouteParams } from '../engine/router.ts'
import type { PaintedBlocks, ZoneLimits } from '../engine/zones.ts'

export type PlanRequest = {
  id: number
  home: LngLat
  zones: ZoneLimits
  /** null: the suggested painting. */
  painted: PaintedBlocks | null
  schoolHolidays: boolean
  calendarEdits: CalendarEdits
  params: RouteParams
}

export type PlanResponse = { id: number; route: Route; ms: number } | { id: number; error: string }
