import type { CalendarEdits } from '../engine/calendar.ts'
import type { LngLat } from '../engine/geo.ts'
import type { Route, RouteParams } from '../engine/router.ts'
import type { PaintedCells } from '../engine/cells.ts'
import type { ZoneLimits } from '../engine/zones.ts'

export type PlanRequest = {
  id: number
  home: LngLat
  zones: ZoneLimits
  /** Painted squares; null: the suggested ones. */
  paintedCells: PaintedCells | null
  schoolHolidays: boolean
  calendarEdits: CalendarEdits
  params: RouteParams
}

/** Load the streets around these points ahead of the first plan. No reply. */
export type WarmRequest = { warm: LngLat[] }

export type PlanResponse = { id: number; route: Route; ms: number } | { id: number; error: string }
