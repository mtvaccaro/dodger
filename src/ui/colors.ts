import type { Zone } from '../engine/zones.ts'

export const ZONE_COLOR: Record<Zone, string> = {
  green: '#22c55e',
  yellow: '#eab308',
  red: '#ef4444',
  out: '#6b7280',
}
export const MUTED = '#4b5563'

/** Colors by score band (see engine/grade.ts band): 9s green down to under-6 red. */
export const SCORE_COLOR: Record<number, string> = {
  9: '#22c55e',
  8: '#a3e635',
  7: '#facc15',
  6: '#fb923c',
  5: '#ef4444',
}

/** Blocks painted by hand in Settings: always fine (bright green) or never (purple, apart from the zone colors). */
export const PAINT_COLOR = { always: '#4ade80', never: '#a855f7' } as const
