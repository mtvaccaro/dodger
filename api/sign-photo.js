import { put } from '@vercel/blob'
import { randomBytes } from 'node:crypto'
import { LIMITS, clientKey, json, rateLimit } from './_lib/push.js'

/**
 * A sign photo the driver chose to send from Save spot (src/ui/signPhotoUpload.ts), so Dodger can check the sign
 * against its block data. Multipart form: `photo` (JPEG, already downscaled and re-encoded on the phone, so it has no
 * EXIF), `faceId`, `side` (L or R), `rule` (the rules the app showed for the block) and `savedAt`.
 *
 * Stored in the private Vercel Blob store `dodger-sign-photos` as signs/<faceId>/<side>/<id>.jpg, with a record next to
 * it, <id>.json: the block, side, rules shown and the hour the spot was saved (Blob has no custom metadata). No
 * coordinates, device id, user id or IP. Metadata segments left in the JPEG are dropped here too.
 * Review them with `vercel env run -e production -- node scripts/review/sign-photos.mjs`.
 *
 * Env: BLOB_READ_WRITE_TOKEN (set by connecting the store) and Upstash Redis for the rate limit. Missing ones get a
 * 503 with the list.
 */

/** Vercel's request body limit is 4.5 MB; a 1600 px JPEG is far under this. */
export const MAX_BYTES = 4_000_000
const FACE_ID = /^\d{1,7}[LR]$/

/** @param {Request} req */
export async function POST(req) {
  const redisSet = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
  const missing = [
    ...(redisSet ? [] : ['UPSTASH_REDIS_REST_URL or KV_REST_API_URL']),
    ...(process.env.BLOB_READ_WRITE_TOKEN ? [] : ['BLOB_READ_WRITE_TOKEN']),
  ]
  if (missing.length) return json({ error: 'sign photos not configured', missing }, 503)

  const size = Number(req.headers.get('content-length') || 0)
  if (size > MAX_BYTES + 10_000) return json({ error: 'too large' }, 413)
  const limited =
    (await rateLimit('sp', clientKey(req), LIMITS.signPhotosIpHour, 3600)) ??
    (await rateLimit('sp', 'all', LIMITS.signPhotosPerDay, 86_400))
  if (limited) return limited

  let form
  try {
    form = await req.formData()
  } catch {
    return json({ error: 'bad request' }, 400)
  }
  const photo = form.get('photo')
  const faceId = String(form.get('faceId') ?? '')
  const side = String(form.get('side') ?? '')
  const rule = String(form.get('rule') ?? '')
    .trim()
    .slice(0, 300)
  if (!(photo instanceof Blob) || !FACE_ID.test(faceId) || (side !== 'L' && side !== 'R') || !faceId.endsWith(side))
    return json({ error: 'bad request' }, 400)
  if (photo.size > MAX_BYTES) return json({ error: 'too large' }, 413)
  const bytes = new Uint8Array(await photo.arrayBuffer())
  if (!isJpeg(bytes)) return json({ error: 'not a jpeg' }, 415)

  const record = { faceId, side, rule, savedHour: hourOf(String(form.get('savedAt') ?? '')) }
  const base = `signs/${faceId}/${side}/${randomBytes(12).toString('hex')}`
  try {
    const opts = /** @type {const} */ ({ access: 'private', addRandomSuffix: false })
    await put(`${base}.jpg`, Buffer.from(stripJpegMetadata(bytes)), { ...opts, contentType: 'image/jpeg' })
    await put(`${base}.json`, JSON.stringify(record), { ...opts, contentType: 'application/json' })
  } catch (e) {
    console.error('sign photo upload failed:', e.message)
    return json({ error: 'storage failed' }, 502)
  }
  return json({ ok: true })
}

export const isJpeg = (b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff

/**
 * The hour the spot was saved, as an ISO string rounded down to the hour. Anything not within a day of now (a wrong
 * clock, or junk) falls back to this hour.
 */
export function hourOf(savedAt, now = Date.now()) {
  const t = Date.parse(savedAt)
  const at = Number.isFinite(t) && Math.abs(t - now) < 86_400_000 ? t : now
  return new Date(Math.floor(at / 3600_000) * 3600_000).toISOString()
}

/**
 * Drops APP1–APP15 (EXIF, XMP, ICC and maker data, where GPS lives) and comment segments from a JPEG, keeping the
 * image itself. The phone already re-encodes through a canvas, which writes none; this is the server's own check.
 * @param {Uint8Array} b
 */
export function stripJpegMetadata(b) {
  const out = [b.subarray(0, 2)]
  let i = 2
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1]
    // Start of scan: the rest is image data.
    if (marker === 0xda) break
    // Markers with no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(b.subarray(i, i + 2))
      i += 2
      continue
    }
    const len = (b[i + 2] << 8) | b[i + 3]
    const end = i + 2 + len
    if (end > b.length) break
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe
    if (!drop) out.push(b.subarray(i, end))
    i = end
  }
  out.push(b.subarray(i))
  const total = out.reduce((n, p) => n + p.length, 0)
  const res = new Uint8Array(total)
  let o = 0
  for (const p of out) {
    res.set(p, o)
    o += p.length
  }
  return res
}
