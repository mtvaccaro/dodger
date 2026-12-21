import { createHash, createHmac } from 'node:crypto'

/**
 * A small S3 client (Signature Version 4, path-style URLs) for the bucket set up in Vercel: put an object, presign a
 * GET, list and head objects. Works with any S3-compatible store (Tigris, R2, AWS).
 *
 * Env: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, AWS_REGION (default `auto`) and
 * SIGN_PHOTOS_BUCKET (the bucket's name).
 */

const env = (k) => process.env[k]?.trim() || undefined

/** The env vars the bucket needs that aren't set. */
export function missingS3Config() {
  return ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_ENDPOINT_URL_S3', 'SIGN_PHOTOS_BUCKET'].filter(
    (k) => !env(k),
  )
}

function config() {
  return {
    key: env('AWS_ACCESS_KEY_ID'),
    secret: env('AWS_SECRET_ACCESS_KEY'),
    endpoint: env('AWS_ENDPOINT_URL_S3').replace(/\/+$/, ''),
    region: env('AWS_REGION') || 'auto',
    bucket: env('SIGN_PHOTOS_BUCKET'),
  }
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()
/** RFC 3986 encoding, as SigV4 wants it. */
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const encPath = (p) => p.split('/').map(enc).join('/')

/**
 * Signs a request for an object in the bucket (or the bucket itself, with no key). `query` and `headers` are plain
 * objects; returns the URL and the headers to send. With `presign`, the signature goes in the query string instead,
 * for a link that works for `presign` seconds.
 * @param {{ method: string, key?: string, query?: Record<string, string>, headers?: Record<string, string>,
 *   body?: Uint8Array | string, presign?: number, now?: Date }} o
 */
export function sign({ key = '', ...o }) {
  const c = config()
  const url = new URL(`${c.endpoint}/${encPath(c.bucket)}${key ? `/${encPath(key)}` : ''}`)
  return signRequest({ ...o, url, creds: c })
}

/**
 * SigV4 for a request to `url`, exported so a test can check it against AWS's published examples.
 * @param {{ method: string, url: URL, creds: { key: string, secret: string, region: string },
 *   query?: Record<string, string>, headers?: Record<string, string>, body?: Uint8Array | string, presign?: number,
 *   now?: Date }} o
 */
export function signRequest({ method, url, creds: c, query = {}, headers = {}, body = '', presign, now = new Date() }) {
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const scope = `${day}/${c.region}/s3/aws4_request`
  const payloadHash = presign ? 'UNSIGNED-PAYLOAD' : sha256(body)
  const h = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])) }
  h.host = url.host
  if (!presign) {
    h['x-amz-date'] = amzDate
    h['x-amz-content-sha256'] = payloadHash
  }
  const signedHeaders = Object.keys(h).sort().join(';')
  const q = { ...query }
  if (presign) {
    Object.assign(q, {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${c.key}/${scope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(presign),
      'X-Amz-SignedHeaders': signedHeaders,
    })
  }
  const canonicalQuery = Object.keys(q)
    .sort()
    .map((k) => `${enc(k)}=${enc(q[k])}`)
    .join('&')
  const canonical = [
    method,
    url.pathname,
    canonicalQuery,
    Object.keys(h)
      .sort()
      .map((k) => `${k}:${h[k]}\n`)
      .join(''),
    signedHeaders,
    payloadHash,
  ].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')
  let k = hmac(`AWS4${c.secret}`, day)
  for (const part of [c.region, 's3', 'aws4_request']) k = hmac(k, part)
  const signature = createHmac('sha256', k).update(toSign).digest('hex')
  if (presign) {
    url.search = `${canonicalQuery}&X-Amz-Signature=${signature}`
    return { url: url.toString(), headers: {} }
  }
  url.search = canonicalQuery
  delete h.host
  h.authorization = `AWS4-HMAC-SHA256 Credential=${c.key}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return { url: url.toString(), headers: h }
}

/** S3 metadata must be ASCII, so values are percent-encoded. */
export const metaValue = (v) => encodeURIComponent(String(v)).slice(0, 1024)

/**
 * Stores an object. `meta` becomes x-amz-meta-* headers.
 * @param {string} key @param {Uint8Array} body @param {string} type @param {Record<string, string>} meta
 */
export async function putObject(key, body, type, meta = {}) {
  const headers = { 'content-type': type }
  for (const [k, v] of Object.entries(meta)) headers[`x-amz-meta-${k}`] = metaValue(v)
  const s = sign({ method: 'PUT', key, headers, body })
  const res = await fetch(s.url, {
    method: 'PUT',
    headers: s.headers,
    body: /** @type {BodyInit} */ (/** @type {unknown} */ (body)),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`S3 PUT ${res.status}: ${(await res.text()).slice(0, 300)}`)
}

/** A link to an object that works for `seconds`. */
export const presignGet = (key, seconds = 3600) => sign({ method: 'GET', key, presign: seconds }).url

/**
 * Lists objects under `prefix` (newest last, as S3 sorts by key), following continuation tokens up to `max`.
 * @returns {Promise<{ key: string, size: number, modified: string }[]>}
 */
export async function listObjects(prefix, max = 1000) {
  const out = []
  let token
  do {
    const query = { 'list-type': '2', prefix }
    if (token) query['continuation-token'] = token
    const s = sign({ method: 'GET', query })
    const res = await fetch(s.url, { headers: s.headers })
    const xml = await res.text()
    if (!res.ok) throw new Error(`S3 list ${res.status}: ${xml.slice(0, 300)}`)
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const tag = (t) => m[1].match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1] ?? ''
      out.push({ key: unescapeXml(tag('Key')), size: Number(tag('Size')), modified: tag('LastModified') })
    }
    token = xml.match(/<NextContinuationToken>([^<]*)</)?.[1]
  } while (token && out.length < max)
  return out
}

/** An object's metadata (x-amz-meta-*, decoded), or null if it's gone. */
export async function headObject(key) {
  const s = sign({ method: 'HEAD', key })
  const res = await fetch(s.url, { method: 'HEAD', headers: s.headers })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`S3 HEAD ${res.status}`)
  const meta = {}
  res.headers.forEach((v, k) => {
    if (k.startsWith('x-amz-meta-')) meta[k.slice(11)] = safeDecode(v)
  })
  return meta
}

const safeDecode = (v) => {
  try {
    return decodeURIComponent(v)
  } catch {
    return v
  }
}
const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
