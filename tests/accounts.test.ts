import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { pglitePool } from './pgliteShim.ts'

// Real Postgres (PGlite, in process) behind stand-ins for Neon's drivers, so the migrations, the SQL and Better Auth's
// sign-in run for real. Resend, Upstash Redis and QStash are faked.
const pg = new PGlite()

type Lazy = PromiseLike<unknown[]> & { text: string; params: unknown[] }
const param = (p: unknown) => (p && typeof p === 'object' && !(p instanceof Date) ? JSON.stringify(p) : p)
const lazy = (text: string, params: unknown[]): Lazy => ({
  text,
  params,
  then: (ok, fail) =>
    pg
      .query(text, params.map(param))
      .then((r) => r.rows)
      .then(ok, fail),
})
vi.mock('@neondatabase/serverless', () => ({
  neon: () => {
    const q = (strings: TemplateStringsArray, ...vals: unknown[]) =>
      lazy(
        strings.reduce((a, s, i) => `${a}$${i}${s}`),
        vals,
      )
    q.query = (text: string, params: unknown[] = []) => lazy(text, params)
    q.transaction = (list: Lazy[]) =>
      pg.transaction(async (tx) => {
        const out = []
        for (const l of list) out.push((await tx.query(l.text, l.params.map(param))).rows)
        return out
      })
    return q
  },
}))

// Resend: capture each code instead of sending it.
const mail: { to: string; subject: string; text: string }[] = []
let resendStatus = 200
vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
  if (!String(url).startsWith('https://api.resend.com/')) throw new Error(`unexpected fetch ${url}`)
  if (resendStatus !== 200) return new Response('{}', { status: resendStatus })
  const b = JSON.parse(String(init.body))
  mail.push({ to: b.to[0], subject: b.subject, text: b.text })
  return new Response('{"id":"e1"}')
})

const kv = new Map<string, unknown>()
const sets = new Map<string, Set<string>>()
const cancelled: string[] = []
vi.mock('@upstash/redis', () => ({
  Redis: class {
    async get(k: string) {
      return kv.get(k) ?? null
    }
    async set(k: string, v: unknown) {
      kv.set(k, structuredClone(v))
      return 'OK'
    }
    async del(k: string) {
      kv.delete(k)
      sets.delete(k)
    }
    async incr(k: string) {
      const n = ((kv.get(k) as number) ?? 0) + 1
      kv.set(k, n)
      return n
    }
    async expire() {}
    async sadd(k: string, m: string) {
      sets.set(k, (sets.get(k) ?? new Set()).add(m))
    }
    async srem(k: string, m: string) {
      sets.get(k)?.delete(m)
    }
    async smembers(k: string) {
      return [...(sets.get(k) ?? [])]
    }
    async zrem() {}
  },
}))
vi.mock('@upstash/qstash', () => ({
  Client: class {
    messages = { cancel: async (ids: string[]) => void cancelled.push(...ids) }
  },
  Receiver: class {},
}))

const ENV = {
  BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret',
  RESEND_API_KEY: 're_test',
  DATABASE_URL: 'postgres://test',
  PUBLIC_ORIGIN: 'https://dodger.nyc',
  UPSTASH_REDIS_REST_URL: 'https://redis.test',
  UPSTASH_REDIS_REST_TOKEN: 't',
  QSTASH_TOKEN: 'q',
  QSTASH_CURRENT_SIGNING_KEY: 'c',
  QSTASH_NEXT_SIGNING_KEY: 'n',
  VAPID_PUBLIC_KEY: 'p',
  VAPID_PRIVATE_KEY: 'k',
}
Object.assign(process.env, ENV)

const me = await import('../api/me/index.js')
const prefsApi = await import('../api/me/prefs.js')
const carApi = await import('../api/me/car/index.js')
const leaveApi = await import('../api/me/car/leave.js')
const push = await import('../api/_lib/push.js')
const authLib = await import('../api/_lib/auth.js')
const sendOtp = await import('../api/auth/email-otp/send-verification-otp.js')
const signInOtp = await import('../api/auth/sign-in/email-otp.js')
const getSession = await import('../api/auth/get-session.js')
const { migrate } = await import('../api/_lib/db.js')
const { sql } = await import('../api/_lib/db.js')

const call = async (
  handler: (r: Request) => Promise<Response>,
  method: string,
  body?: unknown,
  o: { token?: string | null; path?: string } = {},
) => {
  const headers: Record<string, string> = {}
  const token = o.token === undefined ? tokens.alice : o.token
  if (token) headers.authorization = `Bearer ${token}`
  const res = await handler(
    new Request(`https://dodger.nyc${o.path ?? '/api/me'}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  )
  return { status: res.status, body: await res.json() }
}

const HOUR = 3600_000
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString()
const car = (id: string, parkedHoursAgo: number) => ({
  id,
  at: [-73.98, 40.67],
  faceId: '12R',
  place: 'Union Street, 6th Avenue → 7th Avenue (right curb)',
  parkedAt: ago(parkedHoursAgo),
  deadline: ago(-20),
})

const MIGRATIONS = ['001_accounts.sql', '002_auth.sql']
beforeAll(async () => {
  const files = MIGRATIONS.map((name) => ({ name, text: readFileSync(`db/migrations/${name}`, 'utf8') }))
  expect(await migrate(sql(), files)).toEqual(MIGRATIONS)
  expect(await migrate(sql(), files)).toEqual([])
  authLib.setAuth(authLib.makeAuth(pglitePool(pg)))
})

const auth = (
  handler: { POST?: (r: Request) => Promise<Response>; GET?: (r: Request) => Promise<Response> },
  path: string,
  body?: unknown,
  ip = '1.2.3.4',
) =>
  (handler.POST ?? handler.GET)!(
    new Request(`https://dodger.nyc/api/auth/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://dodger.nyc', 'x-real-ip': ip },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  )

/** Sign in with an emailed code, the way the app will; returns the session token. */
async function signIn(email: string) {
  const sent = await auth(sendOtp, 'email-otp/send-verification-otp', { email, type: 'sign-in' })
  expect(sent.status).toBe(200)
  const otp = /\b(\d{6})\b/.exec(mail.at(-1)!.text)![1]
  const res = await auth(signInOtp, 'sign-in/email-otp', { email, otp })
  expect(res.status).toBe(200)
  return res.headers.get('set-auth-token')!
}

const tokens: Record<string, string> = {}
beforeEach(async () => {
  await pg.exec(
    'delete from cars; delete from prefs; delete from users; delete from auth_sessions; delete from auth_accounts; delete from auth_users; delete from auth_verifications;',
  )
  kv.clear()
  sets.clear()
  cancelled.length = 0
  mail.length = 0
  resendStatus = 200
  tokens.alice = await signIn('alice@example.com')
})

afterEach(() => Object.assign(process.env, ENV))

describe('accounts config and auth', () => {
  it('answers 503 with the missing env vars when accounts aren’t set up', async () => {
    delete process.env.BETTER_AUTH_SECRET
    delete process.env.DATABASE_URL
    delete process.env.RESEND_API_KEY
    const r = await call(me.GET, 'GET')
    expect(r.status).toBe(503)
    expect(r.body.missing).toEqual(['BETTER_AUTH_SECRET', 'DATABASE_URL or POSTGRES_URL'])
    const a = await auth(sendOtp, 'email-otp/send-verification-otp', { email: 'a@b.co', type: 'sign-in' })
    expect(a.status).toBe(503)
    expect((await a.json()).missing).toEqual(['BETTER_AUTH_SECRET', 'DATABASE_URL or POSTGRES_URL', 'RESEND_API_KEY'])
  })

  it('answers 401 without a valid session token', async () => {
    expect((await call(me.GET, 'GET', undefined, { token: null })).status).toBe(401)
    expect((await call(me.GET, 'GET', undefined, { token: 'forged' })).status).toBe(401)
  })

  it('emails a 6-digit code, and a wrong one doesn’t sign in', async () => {
    expect(mail[0]).toMatchObject({ to: 'alice@example.com' })
    expect(mail[0].subject).toMatch(/^\d{6} /)
    await auth(sendOtp, 'email-otp/send-verification-otp', { email: 'bob@example.com', type: 'sign-in' })
    const res = await auth(signInOtp, 'sign-in/email-otp', { email: 'bob@example.com', otp: '000000' })
    expect(res.status).toBe(400)
    expect(res.headers.get('set-auth-token')).toBeNull()
  })

  it('the session token works as a bearer token for get-session', async () => {
    const r = await getSession.GET(
      new Request('https://dodger.nyc/api/auth/get-session', { headers: { authorization: `Bearer ${tokens.alice}` } }),
    )
    expect((await r.json()).user.email).toBe('alice@example.com')
  })

  it('stops sending codes at the daily cap, with a 429 the app can show', async () => {
    kv.set(`rl:code-day:all:${Math.floor(Date.now() / 1000 / 86_400)}`, authLib.CODE_LIMITS.perDay)
    const r = await auth(
      sendOtp,
      'email-otp/send-verification-otp',
      { email: 'bob@example.com', type: 'sign-in' },
      '9.9.9.9',
    )
    expect(r.status).toBe(429)
    expect((await r.json()).code).toBe('CODE_LIMIT')
  })

  it('passes on Resend’s own limit as the same 429', async () => {
    resendStatus = 429
    const r = await auth(
      sendOtp,
      'email-otp/send-verification-otp',
      { email: 'bob@example.com', type: 'sign-in' },
      '9.9.9.9',
    )
    expect(r.status).toBe(429)
    resendStatus = 500
    const e = await auth(
      sendOtp,
      'email-otp/send-verification-otp',
      { email: 'cy@example.com', type: 'sign-in' },
      '9.9.9.9',
    )
    expect(e.status).toBe(502)
    expect((await e.json()).code).toBe('EMAIL_FAILED')
  })

  it('limits code requests per IP', async () => {
    let last = 0
    for (let i = 0; i <= authLib.CODE_LIMITS.perIpHour; i++)
      last = (
        await auth(
          sendOtp,
          'email-otp/send-verification-otp',
          { email: `p${i}@example.com`, type: 'sign-in' },
          '5.5.5.5',
        )
      ).status
    expect(last).toBe(429)
  })

  it('creates the user on the first call, with the email they signed in with', async () => {
    const r = await call(me.GET, 'GET')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({
      user: { email: 'alice@example.com' },
      prefs: null,
      car: null,
      history: [],
      nextBefore: null,
    })
  })
})

describe('prefs', () => {
  it('keeps the newer write and hands back the server copy for an older one', async () => {
    const t = ago(1)
    const newer = await call(prefsApi.PUT, 'PUT', { data: { onboarded: true }, updatedAt: t })
    expect(newer.body.saved).toBe(true)
    const older = await call(prefsApi.PUT, 'PUT', { data: { onboarded: false }, updatedAt: ago(2) })
    expect(older.body).toEqual({ saved: false, prefs: { data: { onboarded: true }, updatedAt: t } })
    expect((await call(me.GET, 'GET')).body.prefs.data).toEqual({ onboarded: true })
  })

  it('rejects a body that isn’t an object with a time', async () => {
    expect((await call(prefsApi.PUT, 'PUT', { data: [1], updatedAt: ago(1) })).status).toBe(400)
    expect((await call(prefsApi.PUT, 'PUT', { data: {}, updatedAt: 'soon' })).status).toBe(400)
    expect((await call(prefsApi.PUT, 'PUT', { data: {}, updatedAt: ago(-48) })).status).toBe(400)
  })

  it('keeps users apart', async () => {
    await call(prefsApi.PUT, 'PUT', { data: { home: [1, 2] }, updatedAt: ago(1) })
    const bob = await signIn('bob@example.com')
    expect((await call(me.GET, 'GET', undefined, { token: bob })).body.prefs).toBeNull()
  })
})

describe('cars', () => {
  it('saves the current car and updates it in place', async () => {
    expect((await call(carApi.PUT, 'PUT', { car: car('100', 3) })).status).toBe(200)
    await call(carApi.PUT, 'PUT', { car: { ...car('100', 3), alertsOff: true } })
    const r = await call(me.GET, 'GET')
    expect(r.body.car).toMatchObject({ id: '100', alertsOff: true })
    expect(r.body.history).toEqual([])
  })

  it('a newer car from another device retires the older one to history', async () => {
    await call(carApi.PUT, 'PUT', { car: car('100', 5) })
    const newer = car('200', 1)
    await call(carApi.PUT, 'PUT', { car: newer })
    const r = await call(me.GET, 'GET')
    expect(r.body.car.id).toBe('200')
    expect(r.body.history).toEqual([expect.objectContaining({ id: '100', leftAt: newer.parkedAt, ticket: null })])
  })

  it('an older car loses to the server’s newer one, with 409 and the server’s car', async () => {
    await call(carApi.PUT, 'PUT', { car: car('200', 1) })
    const r = await call(carApi.PUT, 'PUT', { car: car('100', 5) })
    expect(r.status).toBe(409)
    expect(r.body.car.id).toBe('200')
    expect((await call(me.GET, 'GET')).body.history).toEqual([])
  })

  it('leaves the car with its ticket, and repeating the leave is fine', async () => {
    await call(carApi.PUT, 'PUT', { car: car('100', 5) })
    const leftAt = ago(1)
    expect((await call(leaveApi.POST, 'POST', { id: '100', leftAt, ticket: true })).body.result).toBe('left')
    expect((await call(leaveApi.POST, 'POST', { id: '100', leftAt, ticket: true })).body.result).toBe('already')
    const r = await call(me.GET, 'GET')
    expect(r.body.car).toBeNull()
    expect(r.body.history).toEqual([expect.objectContaining({ id: '100', leftAt, ticket: true })])
    // It can't come back as the current car.
    expect((await call(carApi.PUT, 'PUT', { car: car('100', 5) })).status).toBe(409)
  })

  it('uploads past moves straight into history, once each', async () => {
    const body = { id: '50', leftAt: ago(30), ticket: false, car: car('50', 40) }
    expect((await call(leaveApi.POST, 'POST', body)).body.result).toBe('added')
    expect((await call(leaveApi.POST, 'POST', body)).body.result).toBe('already')
    expect((await call(leaveApi.POST, 'POST', { id: '51', ticket: false })).status).toBe(404)
    expect((await call(leaveApi.POST, 'POST', { ...body, car: car('99', 40) })).status).toBe(400)
  })

  it('pages history newest first', async () => {
    for (let i = 0; i < 52; i++)
      await call(leaveApi.POST, 'POST', { id: `${i}`, leftAt: ago(100 - i), ticket: false, car: car(`${i}`, 101 - i) })
    const first = await call(me.GET, 'GET')
    expect(first.body.history).toHaveLength(50)
    expect(first.body.history[0].id).toBe('51')
    const next = await call(me.GET, 'GET', undefined, {
      path: `/api/me?before=${encodeURIComponent(first.body.nextBefore)}`,
    })
    expect(next.body.history.map((h: { id: string }) => h.id)).toEqual(['1', '0'])
    expect(next.body.nextBefore).toBeNull()
  })

  it('rejects malformed cars', async () => {
    expect((await call(carApi.PUT, 'PUT', { car: { id: 'x' } })).status).toBe(400)
    expect((await call(carApi.PUT, 'PUT', { car: { ...car('a b', 1) } })).status).toBe(400)
    expect((await call(leaveApi.POST, 'POST', { id: '1' })).status).toBe(400)
  })

  it('a ticket answer for a car the server retired itself (ticket unknown) is kept; a known one isn’t overwritten', async () => {
    await call(carApi.PUT, 'PUT', { car: car('100', 5) })
    // Another phone saves a newer car: the server retires 100 with its ticket unknown.
    await call(carApi.PUT, 'PUT', { car: car('200', 1) })
    expect((await call(leaveApi.POST, 'POST', { id: '100', ticket: true, leftAt: ago(2) })).body.result).toBe('already')
    const ticketOf = async (id: string) =>
      (await call(me.GET, 'GET')).body.history.find((m: { id: string }) => m.id === id)?.ticket
    expect(await ticketOf('100')).toBe(true)
    await call(leaveApi.POST, 'POST', { id: '100', ticket: false, leftAt: ago(2) })
    expect(await ticketOf('100')).toBe(true)
  })
})

describe('delete account', () => {
  const DEVICE = '6f1c2b0e-8a8e-4c1f-9a3e-2b9f4f1d7c11'
  const LINKED = '7a2d3c1f-9b9f-4d2a-8b4f-3c0a5e2e8d22'
  const device = (queued: string[]) => ({
    sub: { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'p', auth: 'a' } },
    platform: 'ios',
    standalone: true,
    createdAt: '',
    updatedAt: '',
    spot: {
      version: 'v',
      carId: '100',
      faceId: '12R',
      label: 'l',
      deadline: ago(-20),
      reminders: [],
      queued,
      waiting: [],
    },
  })

  it('removes the data, the devices and their queued reminders, and the provider’s user', async () => {
    await call(prefsApi.PUT, 'PUT', { data: { onboarded: true }, updatedAt: ago(1) })
    await call(carApi.PUT, 'PUT', { car: car('100', 3) })
    await push.putDevice(DEVICE, device(['m1']))
    await push.putDevice(LINKED, device(['m2', 'm3']))
    const { id } = (await call(me.GET, 'GET')).body.user
    await push.linkDevice(id, LINKED)

    const r = await call(me.DELETE, 'DELETE', { deviceId: DEVICE })
    expect(r.body).toEqual({ deleted: true, devices: 2 })
    expect(cancelled.sort()).toEqual(['m1', 'm2', 'm3'])
    expect(await push.getDevice(DEVICE)).toBeNull()
    expect(await push.getDevice(LINKED)).toBeNull()
    expect((await pg.query('select count(*)::int as n from auth_users')).rows).toEqual([{ n: 0 }])
    expect(await pg.query('select count(*)::int as n from cars').then((x) => x.rows)).toEqual([{ n: 0 }])
    const [u] = (await pg.query('select email, deleted_at from users')).rows as { email: null; deleted_at: Date }[]
    expect(u.email).toBeNull()
    expect(u.deleted_at).toBeInstanceOf(Date)
  })

  it('signs out every session, and the same email can start over as a new account', async () => {
    const { id } = (await call(me.GET, 'GET')).body.user
    await call(carApi.PUT, 'PUT', { car: car('1', 1) })
    await call(me.DELETE, 'DELETE')
    expect((await call(me.GET, 'GET')).status).toBe(401)
    tokens.alice = await signIn('alice@example.com')
    const again = (await call(me.GET, 'GET')).body
    expect(again.user.id).not.toBe(id)
    expect(again.car).toBeNull()
  })
})

describe('origins allowed to sign in', () => {
  const PREVIEW = 'dodger-abc123-mattvaccaro-projects.vercel.app'
  const BRANCH = 'dodger-git-claude-x-mattvaccaro-projects.vercel.app'
  const sendFrom = (origin: string) =>
    sendOtp.POST(
      new Request(`https://${PREVIEW}/api/auth/email-otp/send-verification-otp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, 'x-real-ip': '9.9.9.9' },
        body: JSON.stringify({ email: 'bob@example.com', type: 'sign-in' }),
      }),
    )
  const withEnv = async (vars: Record<string, string>, f: () => Promise<void>) => {
    Object.assign(process.env, vars)
    authLib.setAuth(authLib.makeAuth(pglitePool(pg)))
    try {
      await f()
    } finally {
      for (const k of Object.keys(vars)) delete process.env[k]
      authLib.setAuth(authLib.makeAuth(pglitePool(pg)))
    }
  }

  it('a preview trusts its own deployment and branch URLs', async () => {
    await withEnv({ VERCEL_ENV: 'preview', VERCEL_URL: PREVIEW, VERCEL_BRANCH_URL: BRANCH }, async () => {
      expect(authLib.trustedOrigins()).toEqual(expect.arrayContaining([`https://${PREVIEW}`, `https://${BRANCH}`]))
      expect((await sendFrom(`https://${PREVIEW}`)).status).toBe(200)
      expect((await sendFrom(`https://${BRANCH}`)).status).toBe(200)
      expect((await sendFrom('https://evil.example')).status).toBe(403)
    })
  })

  it('production trusts only its own origin, even with Vercel’s URLs set', async () => {
    await withEnv({ VERCEL_ENV: 'production', VERCEL_URL: PREVIEW, VERCEL_BRANCH_URL: BRANCH }, async () => {
      expect(authLib.trustedOrigins()).not.toContain(`https://${PREVIEW}`)
      expect((await sendFrom(`https://${PREVIEW}`)).status).toBe(403)
      expect((await sendFrom('https://dodger.nyc')).status).toBe(200)
    })
  })
})

describe('push devices and the account', () => {
  const PHONE = '8b3e4d2a-1c0f-4e3b-9c5a-4d1b6f3f9e33'
  const TABLET = '9c4f5e3b-2d1a-4f4c-8d6b-5e2c7a4a0f44'
  const sub = { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'p', auth: 'a' } }
  const subscribeApi = () => import('../api/push/subscribe.js')
  const withSpot = (carId: string, queued: string[]) => ({
    sub,
    platform: 'ios',
    standalone: true,
    createdAt: '',
    updatedAt: '',
    spot: { version: 'v', carId, faceId: '12R', label: 'l', deadline: ago(-20), reminders: [], queued, waiting: [] },
  })
  const userId = async () => (await call(me.GET, 'GET')).body.user.id as string
  const linked = async () => [...(sets.get(`user:${await userId()}:devices`) ?? [])].sort()

  it('a push subscribe from a signed-in app links the device; signed out, or with a bad token, it doesn’t', async () => {
    const { POST } = await subscribeApi()
    const body = { deviceId: PHONE, subscription: sub, platform: 'ios' }
    expect((await call(POST, 'POST', body, { path: '/api/push/subscribe', token: null })).status).toBe(200)
    expect((await call(POST, 'POST', body, { path: '/api/push/subscribe', token: 'forged' })).status).toBe(200)
    expect(await linked()).toEqual([])
    expect((await call(POST, 'POST', body, { path: '/api/push/subscribe' })).status).toBe(200)
    expect(await linked()).toEqual([PHONE])
  })

  it('moving the car cancels the other phones’ reminders for it', async () => {
    await call(carApi.PUT, 'PUT', { car: car('100', 3) })
    const id = await userId()
    await push.putDevice(PHONE, withSpot('100', ['m1']))
    await push.putDevice(TABLET, withSpot('100', ['m2']))
    await push.linkDevice(id, PHONE)
    await push.linkDevice(id, TABLET)
    await call(leaveApi.POST, 'POST', { id: '100', ticket: false })
    expect(cancelled.sort()).toEqual(['m1', 'm2'])
    expect((await push.getDevice(TABLET))?.spot).toBeUndefined()
    expect(await push.getDevice(TABLET)).not.toBeNull()
  })

  it('a new car cancels reminders for older cars, and keeps the new car’s', async () => {
    await call(carApi.PUT, 'PUT', { car: car('100', 3) })
    const id = await userId()
    await push.putDevice(PHONE, withSpot('200', ['new']))
    await push.putDevice(TABLET, withSpot('100', ['old']))
    await push.linkDevice(id, PHONE)
    await push.linkDevice(id, TABLET)
    await call(carApi.PUT, 'PUT', { car: car('200', 1) })
    expect(cancelled).toEqual(['old'])
    expect((await push.getDevice(PHONE))?.spot?.carId).toBe('200')
  })

  it('a car corrected to another block cancels the other phones’ reminders for the old block, and keeps the new one’s', async () => {
    await call(carApi.PUT, 'PUT', { car: { ...car('100', 3), faceId: '12R' } })
    const id = await userId()
    // This phone already sent the new block's reminders; the tablet still has the old block's.
    await push.putDevice(PHONE, {
      ...withSpot('100', ['new']),
      spot: { ...withSpot('100', ['new']).spot, faceId: '40L' },
    })
    await push.putDevice(TABLET, withSpot('100', ['old']))
    await push.linkDevice(id, PHONE)
    await push.linkDevice(id, TABLET)
    await call(carApi.PUT, 'PUT', { car: { ...car('100', 3), faceId: '40L' } })
    expect(cancelled).toEqual(['old'])
    expect((await push.getDevice(PHONE))?.spot?.faceId).toBe('40L')
    expect((await push.getDevice(TABLET))?.spot).toBeUndefined()
    // Still the same car, parked at the same time: no move.
    expect((await call(me.GET, 'GET')).body.history).toEqual([])
  })

  it('signing out takes the phone off the account: another phone’s new car leaves its spot alone', async () => {
    const { POST } = await subscribeApi()
    const spotApi = await import('../api/push/spot.js')
    const body = { deviceId: PHONE, subscription: sub, platform: 'ios' }
    expect((await call(POST, 'POST', body, { path: '/api/push/subscribe' })).status).toBe(200)
    expect(await linked()).toEqual([PHONE])
    const id = await userId()
    expect((await push.getDevice(PHONE))?.userId).toBe(id)

    // Sign out: the app clears its spot with the ending session and asks to be unlinked.
    expect(
      (await call(spotApi.DELETE, 'DELETE', { deviceId: PHONE, unlink: true }, { path: '/api/push/spot' })).status,
    ).toBe(200)
    expect(await linked()).toEqual([])
    expect((await push.getDevice(PHONE))?.userId).toBeNull()

    // Signed out, the phone saves a spot of its own; the account's other phone parks a new car.
    await push.putDevice(PHONE, { ...(await push.getDevice(PHONE))!, spot: withSpot('900', ['mine']).spot })
    await call(carApi.PUT, 'PUT', { car: car('200', 1) })
    expect(cancelled).toEqual([])
    expect((await push.getDevice(PHONE))?.spot?.carId).toBe('900')
  })

  it('a push call with no session unlinks a phone whose sign-out never reached the server', async () => {
    const { POST } = await subscribeApi()
    const body = { deviceId: PHONE, subscription: sub, platform: 'ios' }
    await call(POST, 'POST', body, { path: '/api/push/subscribe' })
    expect(await linked()).toEqual([PHONE])
    // Next launch, signed out: the subscription goes up without a session.
    await call(POST, 'POST', body, { path: '/api/push/subscribe', token: null })
    expect(await linked()).toEqual([])
  })

  it('a stale link to a phone now on another account is dropped, and its spot kept', async () => {
    await call(carApi.PUT, 'PUT', { car: car('100', 3) })
    const id = await userId()
    await push.putDevice(PHONE, { ...withSpot('100', ['other']), userId: 'someone-else' })
    await push.linkDevice(id, PHONE)
    await call(leaveApi.POST, 'POST', { id: '100', ticket: false })
    expect(cancelled).toEqual([])
    expect(await linked()).toEqual([])
  })
})
