import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory Redis for the rate limit, and a fake S3 behind fetch.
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

const { POST, hourOf, stripJpegMetadata, isJpeg } = await import('../api/sign-photo.js')
const { signRequest } = await import('../api/_lib/s3.js')

type Put = { url: string; headers: Record<string, string>; body: Uint8Array }
let puts: Put[] = []
let s3Status = 200

const ENV = {
  UPSTASH_REDIS_REST_URL: 'https://redis.test',
  UPSTASH_REDIS_REST_TOKEN: 't',
  AWS_ACCESS_KEY_ID: 'AKIDTEST',
  AWS_SECRET_ACCESS_KEY: 'secret',
  AWS_ENDPOINT_URL_S3: 'https://fly.storage.tigris.dev',
  AWS_REGION: 'auto',
  SIGN_PHOTOS_BUCKET: 'dodger-signs',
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
  s3Status = 200
  counts.clear()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    puts.push({ url, headers: init.headers as Record<string, string>, body: init.body as Uint8Array })
    return new Response(s3Status === 200 ? '' : '<Error>AccessDenied</Error>', { status: s3Status })
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T15:05:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  for (const k of Object.keys(ENV)) delete process.env[k]
})

describe('POST /api/sign-photo', () => {
  it('stores the photo under the block and side with only block, side, rule and hour', async () => {
    const res = await POST(request(good()))
    expect(res.status).toBe(200)
    expect(puts).toHaveLength(1)
    const { url, headers, body } = puts[0]
    expect(url).toMatch(/^https:\/\/fly\.storage\.tigris\.dev\/dodger-signs\/signs\/1234R\/R\/[0-9a-f]{24}\.jpg$/)
    expect(headers['content-type']).toBe('image/jpeg')
    expect(headers['x-amz-meta-face-id']).toBe('1234R')
    expect(headers['x-amz-meta-side']).toBe('R')
    expect(decodeURIComponent(headers['x-amz-meta-rule'])).toBe('No parking Mon & Thu 9–10:30 AM')
    expect(decodeURIComponent(headers['x-amz-meta-saved-hour'])).toBe('2026-12-21T14:00:00.000Z')
    expect(headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDTEST\/20261221\/auto\/s3\/aws4_request/)
    // Nothing that identifies the phone or where it was.
    const meta = Object.keys(headers).filter((k) => k.startsWith('x-amz-meta-'))
    expect(meta.sort()).toEqual(['x-amz-meta-face-id', 'x-amz-meta-rule', 'x-amz-meta-saved-hour', 'x-amz-meta-side'])
    expect(Buffer.from(body).includes('GPSLatitude')).toBe(false)
    expect(Buffer.from(body).includes('JFIF')).toBe(true)
  })

  it('answers 503 with what is missing', async () => {
    delete process.env.SIGN_PHOTOS_BUCKET
    delete process.env.AWS_SECRET_ACCESS_KEY
    const res = await POST(request(good()))
    expect(res.status).toBe(503)
    expect((await res.json()).missing).toEqual(['AWS_SECRET_ACCESS_KEY', 'SIGN_PHOTOS_BUCKET'])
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

  it('says so when the bucket refuses', async () => {
    s3Status = 403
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

  it('signs like the AWS SigV4 examples', () => {
    const creds = {
      key: 'AKIAIOSFODNN7EXAMPLE',
      secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
    }
    const url = new URL('https://examplebucket.s3.amazonaws.com/test.txt')
    const now = new Date('2013-05-24T00:00:00Z')
    expect(signRequest({ method: 'GET', url, creds, presign: 86400, now }).url).toMatch(
      /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/,
    )
    expect(
      signRequest({ method: 'GET', url, creds, headers: { range: 'bytes=0-9' }, now }).headers.authorization,
    ).toMatch(/Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/)
  })
})
