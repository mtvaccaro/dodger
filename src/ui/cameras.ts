import { useEffect, useState } from 'react'
import { indexCameras, type CameraAhead, type CameraIndex, type CameraKind } from '../engine/cameras.ts'
import type { DrivenBlock } from '../engine/router.ts'
import { nyParts } from '../engine/time.ts'
import type { Dataset } from '../engine/types.ts'
import { loadCameras } from './dataset.ts'
import { fmtClock } from './format.ts'

/**
 * The drive card's one quiet line about a suspected camera ahead (DODGER-252). Suspected, since the sites come from
 * ticket data; about driving safely and keeping out of bus lanes, never about the camera itself.
 */
export function cameraLine(c: CameraAhead): string {
  if (c.site.kind === 'busLane') {
    const until =
      c.window && c.window !== 'always' && c.window[2] !== c.window[1] ? ` until ${fmtClock(c.window[2])}` : ''
    return `Bus lane${until}, suspected cameras. Keep out of it.`
  }
  const what = c.site.kind === 'speed' ? 'speed camera' : 'red light camera'
  if (c.site.kind === 'redLight') return `Suspected ${what} at the next light. Drive safely.`
  return c.distM > 0 ? `Suspected ${what} ahead. Drive safely.` : `Suspected ${what} on this block. Drive safely.`
}

/** Suspected camera sites for the streets loaded, while `on` (a drive is open). Loads again as streets are added. */
export function useCameras(on: boolean, ds: Dataset | null): CameraIndex | null {
  const [index, setIndex] = useState<CameraIndex | null>(null)
  useEffect(() => {
    if (!on) return
    let live = true
    loadCameras().then(
      (i) => live && setIndex(i),
      // No camera data (offline, never fetched): no heads-up, the drive goes on.
      () => {},
    )
    return () => {
      live = false
    }
  }, [on, ds])
  return on ? index : null
}

/**
 * Dev and preview builds: `?camera=speed|redLight|lane` puts a camera of that kind on the next block of the route
 * ahead, so the heads-up shows without driving to a real one (`?camera=ahead` is the speed camera).
 */
export const devCamera: string | null =
  import.meta.env.DEV || __SIM__ ? new URLSearchParams(location.search).get('camera') : null

export function devCameraIndex(kind: string, path: DrivenBlock[], atM: number): CameraIndex {
  const k: CameraKind = kind === 'redLight' ? 'redLight' : kind === 'lane' ? 'busLane' : 'speed'
  // The block after the one the car is on, or the first.
  const i = Math.max(
    0,
    path.findIndex((b) => b.startM > atM),
  )
  const b = path[i]
  if (!b) return new Map()
  // A lane in force from an hour ago until two hours from now, whenever the preview is opened.
  const m = nyParts(new Date()).minutes
  const hours: [number, number, number][] = [[127, (m + 1380) % 1440, (m + 120) % 1440]]
  return indexCameras([
    { version: 1, key: 'dev', sites: [{ seg: b.seg, dir: b.dir, kind: k, ...(k === 'busLane' ? { hours } : {}) }] },
  ])
}
