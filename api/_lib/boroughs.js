/**
 * NYC's five boroughs, as the live ASP status keeps them. 311 sometimes suspends alternate side parking in some
 * boroughs only (a storm that hits Staten Island and Queens), so the status, the "No sweeping tomorrow" push, GET
 * /api/asp and the /asp/ page all answer per borough. A spot stores its borough, never its coordinates. Anything
 * saved before boroughs existed, or sent by an app too old to say, counts as Brooklyn, where Dodger started.
 */

/** @typedef {'manhattan' | 'bronx' | 'brooklyn' | 'queens' | 'staten-island'} Borough */

/** @type {Borough[]} */
export const BOROUGHS = ['manhattan', 'bronx', 'brooklyn', 'queens', 'staten-island']
export const DEFAULT_BOROUGH = 'brooklyn'
/** @type {Record<Borough, string>} */
export const BOROUGH_NAMES = {
  manhattan: 'Manhattan',
  bronx: 'the Bronx',
  brooklyn: 'Brooklyn',
  queens: 'Queens',
  'staten-island': 'Staten Island',
}

/** A borough id from a request; `fallback` when it's missing, null when it's not one of the five. */
export function cleanBorough(v, fallback = DEFAULT_BOROUGH) {
  if (v == null || v === '') return fallback
  return typeof v === 'string' && BOROUGHS.includes(/** @type {Borough} */ (v)) ? /** @type {Borough} */ (v) : null
}

/** The borough a stored spot is in. @param {{ borough?: string } | null | undefined} spot @returns {string} */
export const boroughOf = (spot) => cleanBorough(spot?.borough) ?? DEFAULT_BOROUGH

/**
 * Whether a stored day is suspended in a borough. A day stored before boroughs existed has no list: its
 * `suspended` meant Brooklyn.
 * @param {{ suspended: boolean, boroughs?: string[] } | null | undefined} day @param {string} borough
 */
export function suspendedIn(day, borough) {
  if (!day?.suspended) return false
  return Array.isArray(day.boroughs) ? day.boroughs.includes(borough) : borough === DEFAULT_BOROUGH
}

/** "Queens", "Queens and the Bronx", "Manhattan, Queens and the Bronx". @param {string[]} bs */
export function boroughList(bs) {
  const names = bs.map((b) => BOROUGH_NAMES[/** @type {Borough} */ (b)] ?? b)
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
