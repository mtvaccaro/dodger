/**
 * Every adjustable detail of the 3D drive view in one place, with the shipped defaults. The tuning panel (`?tune`)
 * edits these live and keeps them on this device; anything not changed uses the default. Copy the JSON from the panel
 * to make a set of values the new defaults.
 */

export type HolidayMode = 'auto' | 'winter' | 'hanukkah' | 'halloween' | 'july4' | 'easter' | 'off'
export type SkyMode = 'auto' | 'dawn' | 'day' | 'dusk' | 'night' | 'custom'
export type WeatherMode = 'auto' | 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog'

export const DEFAULTS = {
  // Holidays: which, and how much.
  holiday: 'auto' as HolidayMode,
  /** Hanukkah night to show (1–8); 0 follows the calendar. */
  hanukkahNight: 0,
  /** Chance each floor of a row house (one household) decorates a window. */
  windowRateRow: 0.8,
  /** The same for each floor of an apartment building. */
  windowRateApt: 0.63,
  /** When both holidays are on, the share of decorated windows that are menorahs. */
  menorahShare: 0.25,
  /** Share of tree windows with a strand of colored lights around the frame (what reads from the car). */
  treeStrandShare: 0.75,
  /** Share of menorah windows with blue and white lights around the frame. */
  menorahStrandShare: 0.55,
  /** Share of tree rooms with the lamps off, lit only by the tree. */
  lampOffShare: 0.8,
  /** How far behind the glass trees stand, in meters. */
  treeSetbackMin: 0.9,
  treeSetbackMax: 1.95,
  /** Share of trees off to one side of the window, half behind the wall. */
  treeOffCenterShare: 0.4,
  /** Share of row-house doors with a wreath (or bunting, or a spring wreath). */
  wreathShare: 0.5,
  /** Share of wreathed doors with string lights around the frame. */
  doorLightsShare: 0.6,
  /** Share of stoops with lights along the rails. */
  railLightsShare: 0.66,
  /** Share of stoops with blue and white rail lights during Hanukkah. */
  hanukkahRailShare: 0.16,
  /** Share of stoops with pumpkins up the steps at Halloween. */
  pumpkinShare: 0.4,
  /** Bulb size on window and door strands, in meters. */
  bulbSize: 0.45,
  /** Brightness of all holiday lights at night (1 = default). */
  lightsBrightness: 0.55,
  /** Porch light glow on decorated doors (0 = none). */
  porchGlow: 0.75,

  // Holiday dates (month-day, inclusive).
  /** Christmas decorations go up this many days after Thanksgiving. */
  winterStartAfterThanksgiving: 1,
  winterEnd: '01-06',
  halloweenStart: '10-01',
  halloweenEnd: '11-01',
  july4Start: '06-24',
  july4End: '07-11',
  easterDaysBefore: 14,
  easterDaysAfter: 2,
  /** Pretend today is this date (YYYY-MM-DD) for the holidays; blank uses today. */
  previewDate: '',

  // Sky and weather.
  sky: 'auto' as SkyMode,
  /** Hour of day for sky = custom (0–24, decimals ok). */
  skyHour: 11.75,
  weather: 'auto' as WeatherMode,
  /** Overall exposure (1 = default). */
  exposure: 1,
  /** Fog distance (1 = default; higher sees farther). */
  fogDistance: 0.6,
  /** Rain or snow density (1 = default). */
  precipDensity: 0.5,
  /** Share of ordinary windows with a light on. Applies on reload. */
  litWindowShare: 0.42,
  /** How bright lit windows glow at night (1 = default). */
  windowGlow: 0.3,
  /** How bright open storefronts glow at night (1 = as bright as an apartment window). */
  storeGlow: 0.25,
  /** Share of storefronts still open after 10 pm (bars, delis). */
  shopsOpenLate: 0.2,

  // Camera and drive.
  /** Chase camera distance behind the car, meters. */
  cameraBack: 11.5,
  /** Chase camera height, meters. */
  cameraHeight: 9,
  /** How far ahead of the car the camera looks, meters. */
  cameraLookAhead: 24,
  /** Vertical field of view on a phone, degrees. */
  fov: 66,
  /** Demo drive speed, mph. */
  demoSpeedMph: 11,
  /** How strongly the camera turns toward home on arrival (0 = not at all). */
  homeSwing: 1,

  // Street.
  /** Street trees from the tree census. */
  streetTrees: false,
  /** Tint over the parking lane showing the curb state. */
  laneTint: 0.17,
  /** How far ahead curb callouts (Hydrant, No standing) appear, meters. */
  calloutRange: 140,
  /** Build distance around the car, meters. Farther costs memory and frame time. */
  drawDistance: 420,

  // Home.
  /** Share of home's windows lit. Applies on reload. */
  homeLitShare: 0.55,
}

export type Tuning = typeof DEFAULTS
export type TuneKey = keyof Tuning

const KEY = 'dodger.drive3d.tuning.v1'

function load(): Tuning {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Tuning>
    const t = { ...DEFAULTS }
    for (const k of Object.keys(DEFAULTS) as TuneKey[])
      if (k in saved && typeof saved[k] === typeof DEFAULTS[k]) (t as Record<string, unknown>)[k] = saved[k]
    return t
  } catch {
    return { ...DEFAULTS }
  }
}

/** The live values. Read anywhere; change only through setTune. */
export const tune: Tuning = load()

const listeners = new Set<(changed: TuneKey[]) => void>()

/** Subscribe to changes; returns the unsubscribe. */
export function onTune(fn: (changed: TuneKey[]) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export function setTune(patch: Partial<Tuning>) {
  const changed = (Object.keys(patch) as TuneKey[]).filter((k) => patch[k] !== tune[k])
  if (!changed.length) return
  Object.assign(tune, patch)
  // Keep only what differs from the defaults, so new defaults reach anyone who didn't change that knob.
  const diff: Partial<Tuning> = {}
  for (const k of Object.keys(DEFAULTS) as TuneKey[])
    if (tune[k] !== DEFAULTS[k]) (diff as Record<string, unknown>)[k] = tune[k]
  localStorage.setItem(KEY, JSON.stringify(diff))
  for (const fn of listeners) fn(changed)
}

export function resetTune(keys: TuneKey[] = Object.keys(DEFAULTS) as TuneKey[]) {
  const patch: Partial<Tuning> = {}
  for (const k of keys) (patch as Record<string, unknown>)[k] = DEFAULTS[k]
  setTune(patch)
}

/** Only the values that differ from the defaults. */
export function tuneDiff(): Partial<Tuning> {
  const diff: Partial<Tuning> = {}
  for (const k of Object.keys(DEFAULTS) as TuneKey[])
    if (tune[k] !== DEFAULTS[k]) (diff as Record<string, unknown>)[k] = tune[k]
  return diff
}

/** Keys whose change needs the street rebuilt around the car. */
export const REBUILD_KEYS: TuneKey[] = [
  'holiday',
  'hanukkahNight',
  'windowRateRow',
  'windowRateApt',
  'menorahShare',
  'treeStrandShare',
  'menorahStrandShare',
  'treeSetbackMin',
  'treeSetbackMax',
  'treeOffCenterShare',
  'wreathShare',
  'doorLightsShare',
  'railLightsShare',
  'hanukkahRailShare',
  'pumpkinShare',
  'winterStartAfterThanksgiving',
  'winterEnd',
  'halloweenStart',
  'halloweenEnd',
  'july4Start',
  'july4End',
  'easterDaysBefore',
  'easterDaysAfter',
  'previewDate',
  'streetTrees',
  'shopsOpenLate',
]
