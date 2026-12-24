import { CarFront, Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from './Button.tsx'
import { createPortal } from 'react-dom'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import { addFix, isDrivingSpeed, type TrackFix } from '../engine/reroute.ts'
import { AT_CAR_M } from './location.ts'

/** Walking pace, for the minutes to the car. */
const WALK_M_PER_MIN = 80
/** How long "You're at your car" shows before the drive starts. */
const ARRIVED_MS = 900

/**
 * Start was tapped away from the car. The guide follows the phone, so the drive can't start until you're at the car:
 * this takes the screen, follows the phone, and starts the drive on its own once you get there. Moving at driving
 * speed starts it too: then you're already in the car (the saved spot is out of date), and `onArrive` gets where the
 * phone is, so the drive is planned from there.
 */
export function WaitForCar({
  car,
  onArrive,
  onCancel,
}: {
  car: LngLat
  onArrive: (drivingFrom?: LngLat) => void
  onCancel: () => void
}) {
  const [meters, setMeters] = useState<number | null>(null)
  const [driving, setDriving] = useState(false)
  const lastAt = useRef<LngLat | null>(null)
  const arrived = driving || (meters != null && meters <= AT_CAR_M)

  useEffect(() => {
    let fixes: TrackFix[] = []
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const at: LngLat = [pos.coords.longitude, pos.coords.latitude]
        lastAt.current = at
        fixes = addFix(fixes, {
          at,
          t: pos.timestamp || Date.now(),
          speed: pos.coords.speed,
          acc: pos.coords.accuracy,
        })
        setMeters(haversineMeters(at, car))
        if (isDrivingSpeed(fixes)) setDriving(true)
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [car])

  useEffect(() => {
    if (!arrived) return
    const t = setTimeout(() => onArrive(driving ? (lastAt.current ?? undefined) : undefined), ARRIVED_MS)
    return () => clearTimeout(t)
  }, [arrived, driving, onArrive])

  const minutes = meters == null ? null : Math.max(1, Math.round(meters / WALK_M_PER_MIN))
  return createPortal(
    <div className="wait-car" role="dialog" aria-modal="true" aria-label="Head to your car">
      <div className={`wait-car-radar${arrived ? ' arrived' : ''}`} aria-hidden>
        <i />
        <i />
        <span>{arrived ? <Check size={34} strokeWidth={3} /> : <CarFront size={34} strokeWidth={2.4} />}</span>
      </div>
      <h2>{driving ? 'You’re driving' : arrived ? 'You’re at your car' : 'Head to your car'}</h2>
      <p>
        {driving
          ? 'Starting your route from here.'
          : arrived
            ? 'Starting your route.'
            : 'Your route starts when you get there.'}
      </p>
      <p className="wait-car-away" aria-live="polite">
        {arrived ? '' : minutes == null ? 'Finding you…' : `About ${minutes} min away`}
      </p>
      {!arrived && (
        <Button variant="secondary" size="lg" className="wait-car-cancel" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </div>,
    document.body,
  )
}
