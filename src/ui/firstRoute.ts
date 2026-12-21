import type { MoveRecord, ParkedCar } from '../store/parking.ts'

/** Set once a route has been built with the longer explanations. Same key as the old route explainer, so anyone who saw that skips them. */
const SEEN_KEY = 'dodger.routeIntro'

/**
 * Whether the route build should explain itself step by step: only the first time. Anyone who has already parked from
 * a drive (a spot with a search time) knows how routes go, so they get the short build.
 */
export function isFirstRoute(car: ParkedCar | null, history: MoveRecord[]): boolean {
  try {
    if (localStorage.getItem(SEEN_KEY)) return false
  } catch {
    return false
  }
  return car?.searchMinutes == null && !history.some((m) => m.searchMinutes != null)
}

export function markFirstRouteSeen() {
  try {
    localStorage.setItem(SEEN_KEY, 'seen')
  } catch {
    // Private mode: the long build shows again next time, which is fine.
  }
}
