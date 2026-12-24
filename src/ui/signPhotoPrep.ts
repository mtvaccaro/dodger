// The sign photo, made ready to send: shrunk, re-encoded without EXIF, and the rules to send with it. No analytics or
// network here, so tests can import it.
import type { BlockFace } from '../engine/types.ts'
import { fmtRule } from './format.ts'

/** The longest side of the photo that's sent, in pixels. Enough to read a sign, and a few hundred KB as JPEG. */
export const MAX_SIDE = 1600

/** Width and height that fit inside `max` on the longest side, never scaled up. */
export function fitSize(w: number, h: number, max = MAX_SIDE) {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

/**
 * Redraws the photo on a canvas and saves it as a new JPEG, at most 1600 px on a side. A canvas carries only pixels,
 * so the EXIF block (GPS position, time, camera) is left behind. The phone's orientation tag is applied first, so the
 * sign stays upright.
 */
export async function prepareSignPhoto(photo: Blob): Promise<Blob> {
  const img = await createImageBitmap(photo, { imageOrientation: 'from-image' })
  const { w, h } = fitSize(img.width, img.height)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
  img.close()
  const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
  if (!out) throw new Error('could not encode the photo')
  return out
}

/** The block's rules as the app showed them on Save spot, for checking the photo against. */
export function rulesShown(face: BlockFace) {
  if (face.disqualified === 'noData') return 'No rules on file'
  return face.rules.length ? face.rules.map(fmtRule).join('; ') : 'No rules on file'
}
