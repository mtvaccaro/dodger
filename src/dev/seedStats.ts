import { useParking, type MoveRecord, type ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { useTabs } from '../ui/tabs.ts'

/** A home on Berkeley Place near 7th Avenue, as in driveLink.ts. */
const DEMO_HOME: [number, number] = [-73.9765, 40.6742]

const PLACES = [
  'Carroll Street, 7th Avenue → 8th Avenue (left side)',
  'Prospect Place, 6th Avenue → 7th Avenue (right side)',
  '5th Street, 7th Avenue → 8th Avenue (left side)',
  'Berkeley Place, 6th Avenue → 7th Avenue (right side)',
  'Union Street, 7th Avenue → 8th Avenue (left side)',
  'President Street, 6th Avenue → 7th Avenue (right side)',
  'Garfield Place, 7th Avenue → 8th Avenue (left side)',
]
/** Stay lengths in days, newest first, with a gap (no spot saved) after the second. */
const STAYS = [3.4, 4.6, 2.2, 5.8, 3.9, 6.3, 2.8, 4.2, 3.1, 5.2, 4.4, 2.9, 3.7, 4.9, 3.3, 5.5]
const H = 3600_000

function car(i: number, parkedAt: Date, goodForHours: number): ParkedCar {
  const place = PLACES[i % PLACES.length]
  return {
    id: `seed-${i}`,
    at: [DEMO_HOME[0] + 0.001 * (i % 5), DEMO_HOME[1] - 0.001 * (i % 3)],
    faceId: `seed-face-${i % PLACES.length}`,
    place,
    street: place.split(', ')[0],
    parkedAt,
    deadline: new Date(parkedAt.getTime() + goodForHours * H),
    deadlineKind: 'cleaning',
    walkMinutes: 3 + (i % 5),
    runwayHours: goodForHours,
    hasPhoto: false,
    score: 72 + ((i * 7) % 24),
    searchMinutes: i % 3 ? 4 + (i % 9) : undefined,
    alertsOff: true,
  }
}

function build(kind: string): { car: ParkedCar | null; history: MoveRecord[] } {
  const now = Date.now()
  if (kind === 'one') return { car: car(0, new Date(now - 3 * H), 4 * 24 + 14), history: [] }
  if (kind !== 'month') return { car: null, history: [] }
  const current = car(0, new Date(now - 54 * H), 6 * 24)
  const history: MoveRecord[] = []
  let leftAt = current.parkedAt.getTime()
  STAYS.forEach((days, i) => {
    if (i === 2) leftAt -= 60 * H
    const parkedAt = leftAt - days * 24 * H
    // Moved a few hours before the sweep each time.
    const c = car(i + 1, new Date(parkedAt), days * 24 + 3 + (i % 4))
    history.unshift({ ...c, leftAt: new Date(leftAt), ticket: false })
    leftAt = parkedAt - 2 * H
  })
  return { car: current, history }
}

/**
 * Dev only: `?stats=none|one|month` opens the Stats tab with no spots, one spot parked 3 hours ago and no moves, or
 * about two months of moves and a spot parked 2 days 6 hours ago. It replaces what this browser has saved.
 */
export function seedStats() {
  const kind = new URLSearchParams(location.search).get('stats')
  if (kind !== 'none' && kind !== 'one' && kind !== 'month') return
  const prefs = usePrefs.getState()
  if (!prefs.onboarded || !prefs.home) prefs.set({ onboarded: true, home: prefs.home ?? DEMO_HOME })
  useTabs.setState({ tab: 'stats' })
  const apply = () => useParking.setState(build(kind))
  if (useParking.persist.hasHydrated()) apply()
  else useParking.persist.onFinishHydration(apply)
}
