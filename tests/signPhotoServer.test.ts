import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory Redis for the rate limit, and Vercel Blob's put.
const counts = new Map<string, number>()
vi.mock('@upstash/redis', () => ({
  Redis: class {
    async incr(k: string) {
      const n = (counts.get(k) ?? 0) + 1
      counts.set(k, n)
      return n
    }
    async expire() {}
  },
}))

type Put = { path: string; body: Buffer | string; opts: Record<string, unknown> }
let puts: Put[] = []
let blobFails = false
vi.mock('@vercel/blob', () => ({
  async put(path: string, body: Buffer | string, opts: Record<string, unknown>) {
    if (blobFails) throw new Error('Vercel Blob: Access denied')
    puts.push({ path, body, opts })
    return { pathname: path, url: `https://store.private.blob.vercel-storage.com/${path}` }
  },
}))

const { POST, hourOf, stripJpegMetadata, isJpeg } = await import('../api/sign-photo.js')

const ENV = {
  UPSTASH_REDIS_REST_URL: 'https://redis.test',
  UPSTASH_REDIS_REST_TOKEN: 't',
  BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_test',
}

/** A JPEG with an EXIF (APP1) segment holding a fake GPS tag, a JFIF APP0 and a comment. */
function jpegWithExif() {
  const seg = (marker: number, payload: number[]) => [
    0xff,
    marker,
    (payload.length + 2) >> 8,
    (payload.length + 2) & 255,
    ...payload,
  ]
  const exif = [...Buffer.from('Exif\0\0GPSLatitude 40.6712')]
  return new Uint8Array([
    0xff,
    0xd8,
    ...seg(0xe0, [...Buffer.from('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...seg(0xe1, exif),
    ...seg(0xfe, [...Buffer.from('comment')]),
    ...seg(0xdb, [0, ...new Array(64).fill(1)]),
    0xff,
    0xda,
    0,
    2,
    9,
    9,
    9,
    0xff,
    0xd9,
  ])
}

function request(fields: Record<string, string | Blob>, headers: Record<string, string> = {}) {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return new Request('https://dodger.nyc/api/sign-photo', {
    method: 'POST',
    body: form,
    headers: { 'x-real-ip': '1.2.3.4', ...headers },
  })
}

const good = () => ({
  photo: new Blob([jpegWithExif()], { type: 'image/jpeg' }),
  faceId: '1234R',
  side: 'R',
  rule: 'No parking Mon & Thu 9–10:30 AM',
  savedAt: '2026-12-21T14:47:12.000Z',
})

beforeEach(() => {
  Object.assign(process.env, ENV)
  puts = []
  blobFails = false
  counts.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T15:05:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  for (const k of Object.keys(ENV)) delete process.env[k]
})

describe('POST /api/sign-photo', () => {
  it('stores the photo privately under the block and side, with a record of block, side, rule and hour', async () => {
    const res = await POST(request(good()))
    expect(res.status).toBe(200)
    expect(puts).toHaveLength(2)
    const [photo, record] = puts
    expect(photo.path).toMatch(/^signs\/1234R\/R\/[0-9a-f]{24}\.jpg$/)
    expect(record.path).toBe(photo.path.replace(/\.jpg$/, '.json'))
    expect(photo.opts).toMatchObject({ access: 'private', contentType: 'image/jpeg', addRandomSuffix: false })
    expect(record.opts).toMatchObject({ access: 'private', contentType: 'application/json' })
    // Only these four fields: nothing that identifies the phone or where it was.
    expect(JSON.parse(record.body as string)).toEqual({
      faceId: '1234R',
      side: 'R',
      rule: 'No parking Mon & Thu 9–10:30 AM',
      savedHour: '2026-12-21T14:00:00.000Z',
    })
    const jpeg = photo.body as Buffer
    expect(isJpeg(jpeg)).toBe(true)
    expect(jpeg.includes('GPSLatitude')).toBe(false)
    expect(jpeg.includes('JFIF')).toBe(true)
  })

  it('answers 503 with what is missing', async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN
    const res = await POST(request(good()))
    expect(res.status).toBe(503)
    expect((await res.json()).missing).toEqual(['BLOB_READ_WRITE_TOKEN'])
    expect(puts).toHaveLength(0)
  })

  it('refuses a bad block, a side that does not match, or something that is not a JPEG', async () => {
    expect((await POST(request({ ...good(), faceId: '../etc' }))).status).toBe(400)
    expect((await POST(request({ ...good(), side: 'L' }))).status).toBe(400)
    expect((await POST(request({ ...good(), photo: new Blob(['<svg/>'], { type: 'image/jpeg' }) }))).status).toBe(415)
    expect(puts).toHaveLength(0)
  })

  it('refuses a body over the limit before reading it', async () => {
    const res = await POST(request(good(), { 'content-length': String(5_000_000) }))
    expect(res.status).toBe(413)
  })

  it('rate-limits one IP', async () => {
    for (let i = 0; i < 20; i++) expect((await POST(request(good()))).status).toBe(200)
    expect((await POST(request(good()))).status).toBe(429)
  })

  it('says so when Blob refuses', async () => {
    blobFails = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(request(good()))).status).toBe(502)
  })
})

describe('helpers', () => {
  it('rounds the saved time down to the hour, and ignores a time far from now', () => {
    const now = Date.parse('2026-12-21T15:05:00Z')
    expect(hourOf('2026-12-21T14:59:59Z', now)).toBe('2026-12-21T14:00:00.000Z')
    expect(hourOf('2020-01-01T00:00:00Z', now)).toBe('2026-12-21T15:00:00.000Z')
    expect(hourOf('junk', now)).toBe('2026-12-21T15:00:00.000Z')
  })

  it('keeps a JPEG with no metadata as it is', () => {
    const b = stripJpegMetadata(jpegWithExif())
    expect(isJpeg(b)).toBe(true)
    expect(stripJpegMetadata(b)).toEqual(b)
    expect(Buffer.from(b).includes('comment')).toBe(false)
  })
})
