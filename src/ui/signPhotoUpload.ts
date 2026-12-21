import type { BlockFace } from '../engine/types.ts'
import { track } from './analytics.ts'
import { prepareSignPhoto, rulesShown } from './signPhotoPrep.ts'

/**
 * Sends the sign photo to Dodger (api/sign-photo.js) with only the block, its side, the rules shown and when the spot
 * was saved. Runs after the spot is saved and never holds it up; resolves true when the server took it.
 */
export async function sendSignPhoto(photo: Blob, face: BlockFace, savedAt: Date) {
  try {
    const jpeg = await prepareSignPhoto(photo)
    const form = new FormData()
    form.append('photo', jpeg, 'sign.jpg')
    form.append('faceId', face.id)
    form.append('side', face.side)
    form.append('rule', rulesShown(face))
    form.append('savedAt', savedAt.toISOString())
    const res = await fetch('/api/sign-photo', { method: 'POST', body: form })
    if (res.ok)
      track('sign_photo_sent', { size_kb: Math.round(jpeg.size / 1024), no_data: face.disqualified === 'noData' })
    return res.ok
  } catch {
    return false
  }
}
