import type { Zone } from '../engine/zones.ts'

/**
 * Brand v0.1 colors for the map, the 3D street and anything drawn on a canvas. The brand's legal green (#1F7A4D) and
 * sweep red (#C8361C) were picked for a light map and fall to about 3.6:1 on black, so these are the same two hues
 * lifted to about 6.7:1 on #111, still matched in lightness to each other. Green and red never differ by hue alone:
 * a legal curb is solid, a sweep is dashed. Yellow is the brand fill: the route, the car and "look here".
 */
export const BRAND = {
  yellow: '#FFD60A',
  black: '#111111',
  legal: '#32AE71',
  sweep: '#E97762',
  /** A curb you can't park on: gray, not red, so warnings come from timing rather than alarm colors. */
  noParking: '#6B6B6B',
  /** A curb with no sign data: drawn dashed. */
  unknown: '#8A8A8A',
  /** Bare concrete, for a curb nobody parks on. */
  concrete: '#A3A19C',
  purple: '#B933AD',
} as const

/** Walk-time bands around home, drawn as soft fills: brand green, yellow and red. */
export const ZONE_COLOR: Record<Zone, string> = {
  green: BRAND.legal,
  yellow: BRAND.yellow,
  red: BRAND.sweep,
  out: '#5c5c5c',
}
export const MUTED = '#3d3d3d'

/** Colors by score band (see engine/grade.ts band): 9s green through yellow down to under-6 red. */
export const SCORE_COLOR: Record<number, string> = {
  9: BRAND.legal,
  8: '#98C23E',
  7: BRAND.yellow,
  6: '#F4A636',
  5: BRAND.sweep,
}

/** Areas marked by hand in Settings: always fine (green) or never (purple, apart from the zone colors). */
export const PAINT_COLOR = { always: BRAND.legal, never: BRAND.purple } as const

/** Type for text drawn on a canvas (map overlays, the lap, 3D labels): Gabarito, with the system face as fallback. */
export const CANVAS_FONT = 'Gabarito, system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif'
