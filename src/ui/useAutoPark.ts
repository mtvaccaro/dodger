import { useEffect, useRef, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import { haversineMeters } from '../engine/geo.ts'

const DRIVING_MPS = 4 // about 9 mph
const STILL_MS = 60_000
const STILL_RADIUS_M = 15

/**
 * While the app is open and the car isn't parked, watch GPS. After driving, staying within 15 m for a minute
 * offers "Parked here?". Web apps get no location in the background, so this only works on screen.
 */
export function useAutoPark(enabled: boolean): { prompt: LngLat | null; dismiss: () => void } {
  const [prompt, setPrompt] = useState<LngLat | null>(null)
  const drove = useRef(false)
  const still = useRef<{ at: LngLat; since: number } | null>(null)
  const dismissedAt = useRef<LngLat | null>(null)

  useEffect(() => {
    if (!enabled || !('geolocation' in navigator)) return
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const p: LngLat = [pos.coords.longitude, pos.coords.latitude]
        const speed = pos.coords.speed ?? 0
        if (speed > DRIVING_MPS) {
          drove.current = true
          still.current = null
          dismissedAt.current = null
          return
        }
        if (!still.current || haversineMeters(still.current.at, p) > STILL_RADIUS_M) {
          still.current = { at: p, since: pos.timestamp }
          return
        }
        const near = dismissedAt.current && haversineMeters(dismissedAt.current, p) < 50
        if (drove.current && !near && pos.timestamp - still.current.since > STILL_MS) setPrompt(p)
      },
      undefined,
      { enableHighAccuracy: true, maximumAge: 5_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [enabled])

  return {
    prompt,
    dismiss: () => {
      dismissedAt.current = prompt
      drove.current = false
      setPrompt(null)
    },
  }
}
