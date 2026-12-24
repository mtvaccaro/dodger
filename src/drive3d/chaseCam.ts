import type { LngLat } from '../engine/geo.ts'
import { fromXY, type XY } from './geom.ts'
import { tune } from './tuning.ts'

/*
 * The 3D drive's chase camera in map terms, so the app's map can stand exactly where the street camera stands when
 * the two views swap. No three.js here: the app reads the type without loading the street.
 */

/** Where the street camera is and what it looks at, with the lens it draws through. */
export type ChaseCam = {
  /** The camera, and its height in meters. */
  eye: LngLat
  alt: number
  /** Where its line of sight meets the ground. */
  at: LngLat
  /** Focal length and the line of sight's height on the canvas (from its top), in CSS pixels. */
  focal: number
  cy: number
  /** The street has drawn its first frames and can be shown. */
  ready: boolean
}

/**
 * The lens for a canvas w×h. A tall phone gets the tuning's field of view; a wider screen gets proportionally less.
 * Above the app's drawer (`inset`), the street renders the top of a taller view, so the car sits low and the road ahead
 * gets the room: `fullH` is that taller view and `fov` its vertical field of view.
 */
export function chaseLens(w: number, h: number, inset: number) {
  const base = w / h < 0.75 ? tune.fov : tune.fov * (55 / 66)
  const cut = inset > 0 ? Math.min(0.4, Math.max(0, (h / w - 1.2) * 0.45)) : 0
  const fullH = h * (1 + cut)
  const fov = (2 * Math.atan(Math.tan((base * Math.PI) / 360) * (1 + cut)) * 180) / Math.PI
  return { fov, fullH, focal: fullH / 2 / Math.tan((fov * Math.PI) / 360) }
}

/** A chase camera from its position and look point in the street's flat meters. */
export function chaseCam(
  eye: XY,
  alt: number,
  look: XY,
  lookAlt: number,
  lens: { fullH: number; focal: number },
  ready: boolean,
): ChaseCam {
  // Follow the line of sight down to the ground: the map's center sits on it.
  const k = alt / Math.max(0.01, alt - lookAlt)
  const at: XY = [eye[0] + (look[0] - eye[0]) * k, eye[1] + (look[1] - eye[1]) * k]
  return { eye: fromXY(eye), alt, at: fromXY(at), focal: lens.focal, cy: lens.fullH / 2, ready }
}
