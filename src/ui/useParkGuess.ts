import { useEffect, useRef } from 'react'
import type { LngLat } from '../engine/geo.ts'
import { newParkWatch, speedOf, watchPark, type OpenDrive } from '../engine/parkGuess.ts'
import { currentDrive } from './analytics.ts'
import { geoPermission } from './location.ts'

/**
 * A drive that hasn't ended in Save spot, kept on this device only (never sent anywhere), so the next time the app
 * opens it can ask "Did you park here?". Cleared by Save spot and by ending the drive.
 */
const KEY = 'dodger.openDrive'

export function loadOpenDrive(): OpenDrive | null {
  try {
    const v = localStorage.getItem(KEY)
    return v ? (JSON.parse(v) as OpenDrive) : null
  } catch {
    return null
  }
}

function saveOpenDrive(d: OpenDrive) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d))
  } catch {
    // Private mode or full storage: the drive just won't be remembered.
  }
}

export function clearOpenDrive() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing to clear.
  }
}

/** Forget where the last drive looked parked (the driver said they're still driving), but keep the drive. */
export function dismissParkGuess() {
  const d = loadOpenDrive()
  if (d?.park) saveOpenDrive({ ...d, park: undefined })
}

/** How often the last position is written down while driving. */
const SAVE_EVERY_MS = 5000

/**
 * While a drive is under way (and location is already allowed): remember it on the device, and call `onPark` when the
 * car looks parked.
 */
export function useParkGuess(
  active: boolean,
  carId: string | null,
  faces: string[],
  onPark: (spot: { at: LngLat; since: number }) => void,
) {
  const latest = useRef({ carId, faces, onPark })
  useEffect(() => {
    latest.current = { carId, faces, onPark }
  })
  // A reroute or more blocks: the blocks on offer change.
  const facesKey = faces.join(',')
  useEffect(() => {
    const d = active ? loadOpenDrive() : null
    if (d) saveOpenDrive({ ...d, faces: latest.current.faces })
  }, [active, facesKey])

  useEffect(() => {
    if (!active) return
    // One record per drive: a reroute or more blocks keep it; a new drive starts over.
    const startedAt = currentDrive()?.startedAt ?? Date.now()
    const old = loadOpenDrive()
    if (!old || old.startedAt !== startedAt)
      saveOpenDrive({ startedAt, carId: latest.current.carId, faces: latest.current.faces })
    if (geoPermission() !== 'granted' || !('geolocation' in navigator)) return
    let watch = newParkWatch()
    let savedAt = 0
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const fix = { at: [pos.coords.longitude, pos.coords.latitude] as LngLat, t: pos.timestamp, speed: pos.coords.speed }
        const speed = speedOf(fix, watch.prev)
        const r = watchPark(watch, fix)
        watch = r.watch
        const d = loadOpenDrive()
        if (!d) return
        if (r.park) {
          saveOpenDrive({ ...d, last: { at: fix.at, t: fix.t, speed }, park: { at: r.park.at, since: r.park.since } })
          latest.current.onPark({ at: r.park.at, since: r.park.since })
        } else if (fix.t - savedAt >= SAVE_EVERY_MS) {
          savedAt = fix.t
          saveOpenDrive({ ...d, last: { at: fix.at, t: fix.t, speed } })
        }
      },
      undefined,
      { enableHighAccuracy: true, maximumAge: 2000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [active])
}
