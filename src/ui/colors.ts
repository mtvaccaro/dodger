import type { Zone } from '../engine/zones.ts'

/**
 * Subway line colors, nudged where they'd disappear on a black map: the G's lime for green, the N/Q/R/W's yellow,
 * the 1/2/3's red.
 */
export const LINE = {
  green: '#6CBE45',
  darkGreen: '#00933C',
  yellow: '#FCCC0A',
  orange: '#FF6319',
  red: '#EE352E',
  purple: '#B933AD',
  blue: '#0039A6',
  sky: '#3D8BFF',
  gray: '#A7A9AC',
} as const

export const ZONE_COLOR: Record<Zone, string> = {
  green: LINE.green,
  yellow: LINE.yellow,
  red: LINE.red,
  out: '#5c5c5c',
}
export const MUTED = '#3d3d3d'

/** Colors by score band (see engine/grade.ts band): 9s green down to under-6 red. */
export const SCORE_COLOR: Record<number, string> = {
  9: LINE.green,
  8: '#B5D334',
  7: LINE.yellow,
  6: LINE.orange,
  5: LINE.red,
}

/** Areas marked by hand in Settings: always fine (green) or never (purple, apart from the zone colors). */
export const PAINT_COLOR = { always: LINE.green, never: LINE.purple } as const
