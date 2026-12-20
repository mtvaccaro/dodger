import { CarFront, Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import { AT_CAR_M } from './location.ts'

/** Walking pace, for the minutes to the car. */
const WALK_M_PER_MIN = 80
/** How long "You're at your car" shows before the drive starts. */
const ARRIVED_MS = 900

/**
 * Start was tapped away from the car. The guide follows the phone, so the drive can't start until you're at the car:
 * this takes the screen, follows the phone, and starts the drive on its own once you get there.
 */
export function WaitForCar({ car, onArrive, onCancel }: { car: LngLat; onArrive: () => void; onCancel: () => void }) {
  const [meters, setMeters] = useState<number | null>(null)
  const arrived = meters != null && meters <= AT_CAR_M

  useEffect(() => {
    const id = navigator.geolocation.watchPosition(
      (pos) => setMeters(haversineMeters([pos.coords.longitude, pos.coords.latitude], car)),
      () => {},
      { enableHighAccuracy: true, maximumAge: 5_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [car])

  useEffect(() => {
    if (!arrived) return
    const t = setTimeout(onArrive, ARRIVED_MS)
    return () => clearTimeout(t)
  }, [arrived, onArrive])

  const minutes = meters == null ? null : Math.max(1, Math.round(meters / WALK_M_PER_MIN))
  return createPortal(
    <div className="wait-car" role="dialog" aria-modal="true" aria-label="Head to your car">
      <div className={`wait-car-radar${arrived ? ' arrived' : ''}`} aria-hidden>
        <i />
        <i />
        <span>{arrived ? <Check size={34} strokeWidth={3} /> : <CarFront size={34} strokeWidth={2.4} />}</span>
      </div>
      <h2>{arrived ? 'You’re at your car' : 'Head to your car'}</h2>
      <p>{arrived ? 'Starting your route.' : 'Your route starts when you get there.'}</p>
      <p className="wait-car-away" aria-live="polite">
        {arrived ? '' : minutes == null ? 'Finding you…' : `About ${minutes} min away`}
      </p>
      {!arrived && (
        <button className="ghost wait-car-cancel" onClick={onCancel}>
          Cancel
        </button>
      )}
    </div>,
    document.body,
  )
}
