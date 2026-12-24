import type { LngLat } from '../engine/geo.ts'
import type { ChaseCam } from '../drive3d/chaseCam.ts'

/*
 * The map's camera as plain numbers, so switching between the map and the 3D street can be one move: the map flies
 * to exactly where the street camera stands (same spot, heading, tilt and lens), and the two crossfade there.
 */

export type Padding = { top: number; bottom: number; left: number; right: number }
export type MapCam = { center: LngLat; zoom: number; pitch: number; bearing: number; padding: Padding; fov: number }

/** MapLibre's own vertical field of view. */
export const MAP_FOV = 36.86989764584402
/** Tilt allowed while the map stands in for the street camera (MapLibre's usual limit is 60). */
export const STREET_PITCH = 85
const EARTH_M = 40_075_016.686
const TILE = 512

type CamMap = {
  getCenter(): { lng: number; lat: number }
  getZoom(): number
  getPitch(): number
  getBearing(): number
  getPadding(): Partial<Padding>
  getVerticalFieldOfView(): number
  setVerticalFieldOfView(fov: number): unknown
  jumpTo(o: { center: LngLat; zoom: number; pitch: number; bearing: number; padding: Padding }): unknown
}

export function readCam(m: CamMap): MapCam {
  const c = m.getCenter()
  return {
    center: [c.lng, c.lat],
    zoom: m.getZoom(),
    pitch: m.getPitch(),
    bearing: m.getBearing(),
    padding: { top: 0, bottom: 0, left: 0, right: 0, ...m.getPadding() },
    fov: m.getVerticalFieldOfView(),
  }
}

/** Every number in the camera is a real number: MapLibre keeps a NaN padding and throws on its next camera read. */
export function isFiniteCam(c: MapCam): boolean {
  const { top, bottom, left, right } = c.padding
  return [c.zoom, c.pitch, c.bearing, c.fov, c.center[0], c.center[1], top, bottom, left, right].every(Number.isFinite)
}

/** Moves the map to `c`; a camera that isn't all real numbers is left out, so it can't break the map. */
export function applyCam(m: CamMap, c: MapCam) {
  if (!isFiniteCam(c)) return
  if (Math.abs(m.getVerticalFieldOfView() - c.fov) > 1e-6) m.setVerticalFieldOfView(c.fov)
  m.jumpTo({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing, padding: c.padding })
}

/**
 * The map camera that sees what the street camera sees, on a map `height` pixels tall whose top lines up with the
 * street's canvas. MapLibre puts its camera `focal` pixels from the center at any zoom, so matching the focal length
 * matches the lens; the padding moves the map's center to the street's line of sight.
 */
export function camFromChase(g: ChaseCam, height: number): MapCam {
  const lat = (g.at[1] * Math.PI) / 180
  const dx = (g.at[0] - g.eye[0]) * (EARTH_M / 360) * Math.cos(lat)
  const dy = (g.at[1] - g.eye[1]) * (EARTH_M / 360)
  const ground = Math.hypot(dx, dy)
  const dist = Math.hypot(ground, g.alt)
  const pxPerM = g.focal / dist
  const zoom = Math.log2((pxPerM * EARTH_M * Math.cos(lat)) / TILE)
  const fov = (2 * Math.atan(height / 2 / g.focal) * 180) / Math.PI
  const off = 2 * g.cy - height
  return {
    center: g.at,
    zoom,
    pitch: (Math.atan2(ground, g.alt) * 180) / Math.PI,
    bearing: (Math.atan2(dx, dy) * 180) / Math.PI,
    padding: { top: Math.max(0, off), bottom: Math.max(0, -off), left: 0, right: 0 },
    fov,
  }
}

const mercX = (lng: number) => (lng + 180) / 360
const mercY = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
const lngOf = (x: number) => x * 360 - 180
const latOf = (y: number) => (Math.atan(Math.sinh((0.5 - y) * 2 * Math.PI)) * 180) / Math.PI
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Between two cameras at t (0..1). The center moves at an even speed on screen while the zoom changes, so pulling up
 * off the street doesn't whip the ground away in the first frames.
 */
export function lerpCam(a: MapCam, b: MapCam, t: number): MapCam {
  const dz = b.zoom - a.zoom
  const s = Math.abs(dz) < 1e-3 ? t : (1 - 2 ** (-dz * t)) / (1 - 2 ** -dz)
  let db = (b.bearing - a.bearing) % 360
  if (db > 180) db -= 360
  if (db < -180) db += 360
  return {
    center: [
      lngOf(mix(mercX(a.center[0]), mercX(b.center[0]), s)),
      latOf(mix(mercY(a.center[1]), mercY(b.center[1]), s)),
    ],
    zoom: mix(a.zoom, b.zoom, t),
    pitch: mix(a.pitch, b.pitch, t),
    bearing: a.bearing + db * t,
    padding: {
      top: mix(a.padding.top, b.padding.top, t),
      bottom: mix(a.padding.bottom, b.padding.bottom, t),
      left: mix(a.padding.left, b.padding.left, t),
      right: mix(a.padding.right, b.padding.right, t),
    },
    fov: mix(a.fov, b.fov, t),
  }
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Moves the map every frame to `at(now)` until it returns null. Returns a stop function.
 */
export function runCam(m: CamMap, at: (now: number) => MapCam | null): () => void {
  let raf = 0
  const tick = (now: number) => {
    const c = at(now)
    if (!c) return
    applyCam(m, c)
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}
