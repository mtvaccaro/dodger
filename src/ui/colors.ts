import type { Zone } from '../engine/zones.ts'

/**
 * Colors for the map, the 3D street and anything drawn on a canvas, from color system A ("Signal on slate",
 * docs/spikes/color-system.md). Legal green and sweep red sit at the same lightness and stay apart for protan and
 * deutan vision; they never differ by color alone either: a legal curb is solid, a sweep is dashed. Yellow is the
 * brand fill: the route and the car. Warnings are amber, always with an icon and words.
 */
export const BRAND = {
  yellow: '#FFD60A',
  black: '#111111',
  legal: '#50C88B',
  sweep: '#EC6359',
  /** A curb you can't park on: gray, not red, so warnings come from timing rather than alarm colors. */
  noParking: '#787E86',
  /** A curb with no sign data: drawn dashed. */
  unknown: '#90969E',
  /** Bare concrete, for a curb nobody parks on. */
  concrete: '#A3A19C',
  purple: '#C198F0',
  /** Warnings: due soon, reminders off. */
  warning: '#EB9A00',
} as const

/** Walk-time bands around home, drawn as soft fills: green, periwinkle and red (yellow is kept for the route). */
export const ZONE_COLOR: Record<Zone, string> = {
  green: BRAND.legal,
  yellow: '#B7C4FF',
  red: BRAND.sweep,
  out: '#787E86',
}
export const MUTED = '#20242B'

/** The UI's neutrals, for map and canvas code that draws next to the app's own surfaces (tokens.css). */
export const INK = {
  bg: '#080D12',
  line2: '#484E55',
  white: '#FFFFFF',
  black: '#000000',
} as const

/** A hex color with alpha, for canvas and map paint: alpha('#FFD60A', 0.5) → 'rgba(255,214,10,0.5)'. */
export const alpha = (hex: string, a: number) =>
  `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`

/**
 * Colors by score band (see engine/grade.ts band): one green that gets brighter as the spot stays legal longer, then
 * amber and red for the short ones. Yellow stays off this scale so it only ever means the route and the car.
 */
export const SCORE_COLOR: Record<number, string> = {
  9: '#7CE0A8',
  8: '#00B16F',
  7: '#00A465',
  6: BRAND.warning,
  5: BRAND.sweep,
}

/** Areas marked by hand in Settings: always fine (green) or never (purple, apart from the zone colors). */
export const PAINT_COLOR = { always: BRAND.legal, never: BRAND.purple } as const

/** Type for text drawn on a canvas (map overlays, the lap, 3D labels): Gabarito, with the system face as fallback. */
export const CANVAS_FONT = 'Gabarito, system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif'
