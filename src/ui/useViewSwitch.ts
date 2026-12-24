import * as maplibregl from 'maplibre-gl'
import type { LngLat } from '../engine/geo.ts'
import { useEffect, useRef, useState } from 'react'
import type { Route } from '../engine/router.ts'
import type { ChaseCam } from '../drive3d/chaseCam.ts'
import { usePrefs } from '../store/prefs.ts'
import { MAP_FOV, STREET_PITCH, applyCam, camFromChase, easeInOut, lerpCam, readCam, runCam, type MapCam } from './mapCamera.ts'

/** The street's fade in (drive3d.css: 0.35s), and the camera's move between the two views. */
const FADE_IN_MS = 450
const MOVE_MS = 1300
/** Give up waiting for the street to draw after this long, and just fade it in. */
const WAIT_MS = 8000
const MAP_PITCH = 60

/**
 * Switching a drive between the map and the 3D street as one camera move. To 3D: the map tilts down and swings in
 * behind the car until it stands exactly where the street camera does (same spot, heading, tilt and lens), then the
 * street fades in over it. To the map: the map takes the street camera's place under the street, the street fades,
 * and the map pulls up and turns back to the view it had before.
 */
export function useViewSwitch(o: {
  map: maplibregl.Map | null
  route: Route | null
  /** Something else owns the camera (the route reveal). */
  held: boolean
  show3d: boolean
  /**
   * Dodger is asking whether you parked: instead of going back to the view from before, the map turns north-up, lies
   * flat and frames these points above the sheet, `inset` pixels tall.
   */
  frame?: LngLat[]
  inset?: number
}) {
  const { map, route } = o
  const [leaving3d, setLeaving3d] = useState(false)
  const [held3d, setHeld3d] = useState(false)
  /** The map's view before it followed the street, to go back to. */
  const overview = useRef<MapCam | null>(null)
  /** The street camera, written by the 3D view every frame. */
  const chase = useRef<ChaseCam | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const synced = useRef(0)
  useEffect(() => () => stop.current?.(), [])

  const move = (m: maplibregl.Map, at: (now: number) => MapCam | null) => {
    stop.current?.()
    stop.current = runCam(m, at)
  }
  const live = (m: maplibregl.Map) => (chase.current ? camFromChase(chase.current, m.getContainer().clientHeight) : null)
  const settle = (m: maplibregl.Map, cam: MapCam) => {
    applyCam(m, cam)
    m.setMaxPitch(Math.max(MAP_PITCH, cam.pitch))
  }

  // While the street shows, the hidden map keeps up with the car every couple of seconds, so its tiles are loaded
  // and the switch back starts from where the street camera is.
  const onAlong3d = () => {
    if (!map || o.held || leaving3d || held3d || performance.now() - synced.current < 2000) return
    // Only a street that's drawing: the camera of one still building, or just closed, isn't where the car is.
    const cam = chase.current?.ready ? live(map) : null
    if (!cam) return
    synced.current = performance.now()
    overview.current ??= readCam(map)
    map.setMaxPitch(STREET_PITCH)
    applyCam(map, cam)
  }

  const switchView = (v: 'map' | '3d') => {
    const prefs = usePrefs.getState()
    if (leaving3d || held3d || v === prefs.driveView) return
    if (!map || !route) return prefs.set({ driveView: v })
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : MOVE_MS
    const t0 = performance.now()
    map.setMaxPitch(STREET_PITCH)
    if (v === 'map') {
      const first = live(map) ?? readCam(map)
      const back = overview.current ?? { ...first, zoom: 17, pitch: 0, fov: MAP_FOV, padding: { top: 0, bottom: 0, left: 0, right: 0 } }
      // The map stands in for the street camera under the fading street, then pulls up; the move starts slowly, so
      // the two still line up while the street fades.
      applyCam(map, first)
      move(map, (now) => {
        const t = ms ? (now - t0) / ms : 1
        if (t >= 1) return settle(map, back), null
        return lerpCam(live(map) ?? first, back, easeInOut(t))
      })
      setLeaving3d(true)
      // The street stays (faded, not drawing) until the map has pulled away: closing it stalls a frame.
      setTimeout(() => {
        usePrefs.getState().set({ driveView: 'map' })
        setLeaving3d(false)
        overview.current = null
        chase.current = null
      }, Math.max(ms, 300) + 50)
    } else {
      const first = readCam(map)
      overview.current = first
      chase.current = null
      let moveAt = 0
      let shownAt = 0
      move(map, (now) => {
        // Building the street and compiling its first frame stall the page for a moment: wait them out with the map
        // still, so the move itself never stutters.
        const seen = chase.current?.ready ? live(map) : null
        if (!seen) {
          if (now - t0 < WAIT_MS) return first
          setHeld3d(false)
          return null
        }
        moveAt ||= now
        const t = ms ? Math.min(1, (now - moveAt) / ms) : 1
        // Once the map stands where the street camera is, fade the street in, keeping the map with the car until it's
        // covered.
        if (t >= 1 && !shownAt) {
          shownAt = now
          setHeld3d(false)
        }
        if (shownAt && now - shownAt > FADE_IN_MS) return null
        return lerpCam(first, seen, easeInOut(t))
      })
      setHeld3d(true)
      prefs.set({ driveView: '3d' })
    }
  }

  // The street closed some other way (parked, drive ended): put the map back as it was before it followed the car.
  // Asking whether you parked (`frame`), it shows that block instead, from the street or the map.
  const frameKey = o.frame?.map((p) => p.join(',')).join(' ') ?? ''
  useEffect(() => {
    if (o.show3d || !map) return
    if (o.frame?.length) {
      stop.current?.()
      overview.current = null
      chase.current = null
      settle(map, { ...readCam(map), pitch: 0, bearing: 0, fov: MAP_FOV, padding: { top: 0, bottom: 0, left: 0, right: 0 } })
      const pts = o.frame
      const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]))
      map.fitBounds(bounds, {
        padding: { top: 90, bottom: (o.inset ?? 0) + 50, left: 50, right: 50 },
        maxZoom: 16.5,
        duration: 600,
      })
      return
    }
    if (!overview.current) return
    const back = overview.current
    overview.current = null
    chase.current = null
    const first = readCam(map)
    const t0 = performance.now()
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 600
    move(map, (now) => {
      const t = ms ? (now - t0) / ms : 1
      if (t >= 1) return settle(map, back), null
      return lerpCam(first, back, easeInOut(t))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.show3d, map, frameKey])

  return { leaving3d, held3d, onAlong3d, switchView, chase }
}
