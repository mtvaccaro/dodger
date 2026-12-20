import type { MoveRecord, ParkedCar } from '../store/parking.ts'

const SEEN_KEY = 'dodger.routeIntro'

/**
 * Whether to show the explainer before a route: only until it's been seen once. Anyone who has already parked from a
 * drive (a spot with a search time) knows how routes go, so they skip it.
 */
export function needsRouteIntro(car: ParkedCar | null, history: MoveRecord[]): boolean {
  try {
    if (localStorage.getItem(SEEN_KEY)) return false
  } catch {
    return false
  }
  return car?.searchMinutes == null && !history.some((m) => m.searchMinutes != null)
}

export function markRouteIntroSeen() {
  try {
    localStorage.setItem(SEEN_KEY, 'seen')
  } catch {
    // Private mode: it shows again next time, which is fine.
  }
}
