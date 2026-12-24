import type { Coverage } from '../engine/tiles.ts'
import { useParking, type ParkedCar } from '../store/parking.ts'

/** Where a block side's number went after rebuilds (Coverage.moved), following a chain; the same id if it didn't move. */
export function followMoved(id: string, moved: Record<string, string>): string {
  for (let hops = 0; moved[id] && hops < 20; hops++) id = moved[id]
  return id
}

/** The parked car and history with any block side that lost its number moved to its new one; null when nothing moved. */
export function withMovedFaces<C extends Pick<ParkedCar, 'faceId'>, H extends Pick<ParkedCar, 'faceId'>>(
  car: C | null,
  history: H[],
  moved: Record<string, string>,
): { car: C | null; history: H[] } | null {
  let changed = false
  const fix = <T extends Pick<ParkedCar, 'faceId'>>(x: T): T => {
    const id = followMoved(x.faceId, moved)
    if (id === x.faceId) return x
    changed = true
    return { ...x, faceId: id }
  }
  const next = { car: car && fix(car), history: history.map(fix) }
  return changed ? next : null
}

/**
 * When a rebuild redrew a street, the block side a spot was saved on gets a new number (scripts/build-data/stableIds.ts
 * lists them). Move the saved car and history over once the stored spots have loaded, so the car's block keeps its
 * rules. Signed in, the change syncs like any other.
 */
export async function applyMovedFaces(cov: Coverage): Promise<void> {
  const moved = cov.moved
  if (!moved) return
  if (!useParking.persist.hasHydrated())
    await new Promise<void>((done) => {
      const off = useParking.persist.onFinishHydration(() => {
        off()
        done()
      })
    })
  const { car, history } = useParking.getState()
  const next = withMovedFaces(car, history, moved)
  if (next) useParking.setState(next)
}
