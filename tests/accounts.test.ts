import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Real Postgres (PGlite, in process) behind a stand-in for Neon's HTTP driver, so the SQL and the migration are
// checked for real. Clerk, Upstash Redis and QStash are faked.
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
      lazy(strings.reduce((a, s, i) => `${a}$${i}${s}`), vals)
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

const deletedAtClerk: string[] = []
vi.mock('@clerk/backend', () => ({
  verifyToken: async (token: string, o: { authorizedParties: string[] }) => {
    if (!o.authorizedParties.includes('https://dodger.nyc')) return { errors: [new Error('azp')] }
    const m = /^tok-(\w+)$/.exec(token)
    return m ? { data: { sub: `user_${m[1]}` } } : { errors: [new Error('bad token')] }
  },
  createClerkClient: () => ({
    users: {
      getUser: async (id: string) => ({ primaryEmailAddress: { emailAddress: `${id.slice(5)}@example.com` } }),
      deleteUser: async (id: string) => void deletedAtClerk.push(id),
    },
  }),
}))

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
  CLERK_SECRET_KEY: 'sk_test_x',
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
const { migrate } = await import('../api/_lib/db.js')
const { sql } = await import('../api/_lib/db.js')

const call = async (
  handler: (r: Request) => Promise<Response>,
  method: string,
  body?: unknown,
  o: { token?: string | null; path?: string } = {},
) => {
  const headers: Record<string, string> = {}
  const token = o.token === undefined ? 'tok-alice' : o.token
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

beforeAll(async () => {
  expect(await migrate(sql(), [{ name: '001_accounts.sql', text: readFileSync('db/migrations/001_accounts.sql', 'utf8') }])).toEqual(['001_accounts.sql'])
})

beforeEach(async () => {
  await pg.exec('delete from cars; delete from prefs; delete from users;')
  kv.clear()
  sets.clear()
  cancelled.length = 0
  deletedAtClerk.length = 0
})

afterEach(() => Object.assign(process.env, ENV))

describe('accounts config and auth', () => {
  it('answers 503 with the missing env vars when accounts aren’t set up', async () => {
    delete process.env.CLERK_SECRET_KEY
    delete process.env.DATABASE_URL
    const r = await call(me.GET, 'GET')
    expect(r.status).toBe(503)
    expect(r.body.missing).toEqual(['CLERK_SECRET_KEY', 'DATABASE_URL or POSTGRES_URL'])
  })

  it('answers 401 without a valid session token', async () => {
    expect((await call(me.GET, 'GET', undefined, { token: null })).status).toBe(401)
    expect((await call(me.GET, 'GET', undefined, { token: 'forged' })).status).toBe(401)
  })

  it('rejects tokens issued for another origin', async () => {
    process.env.CLERK_AUTHORIZED_PARTIES = 'https://elsewhere.example'
    expect((await call(me.GET, 'GET')).status).toBe(401)
    delete process.env.CLERK_AUTHORIZED_PARTIES
  })

  it('creates the user on the first call, with the email from the provider', async () => {
    const r = await call(me.GET, 'GET')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({
      user: { id: 'user_alice', email: 'alice@example.com' },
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
    expect((await call(me.GET, 'GET', undefined, { token: 'tok-bob' })).body.prefs).toBeNull()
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
    const next = await call(me.GET, 'GET', undefined, { path: `/api/me?before=${encodeURIComponent(first.body.nextBefore)}` })
    expect(next.body.history.map((h: { id: string }) => h.id)).toEqual(['1', '0'])
    expect(next.body.nextBefore).toBeNull()
  })

  it('rejects malformed cars', async () => {
    expect((await call(carApi.PUT, 'PUT', { car: { id: 'x' } })).status).toBe(400)
    expect((await call(carApi.PUT, 'PUT', { car: { ...car('a b', 1) } })).status).toBe(400)
    expect((await call(leaveApi.POST, 'POST', { id: '1' })).status).toBe(400)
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
    spot: { version: 'v', carId: '100', faceId: '12R', label: 'l', deadline: ago(-20), reminders: [], queued, waiting: [] },
  })

  it('removes the data, the devices and their queued reminders, and the provider’s user', async () => {
    await call(prefsApi.PUT, 'PUT', { data: { onboarded: true }, updatedAt: ago(1) })
    await call(carApi.PUT, 'PUT', { car: car('100', 3) })
    await push.putDevice(DEVICE, device(['m1']))
    await push.putDevice(LINKED, device(['m2', 'm3']))
    await push.linkDevice('user_alice', LINKED)

    const r = await call(me.DELETE, 'DELETE', { deviceId: DEVICE })
    expect(r.body).toEqual({ deleted: true, devices: 2 })
    expect(cancelled.sort()).toEqual(['m1', 'm2', 'm3'])
    expect(await push.getDevice(DEVICE)).toBeNull()
    expect(await push.getDevice(LINKED)).toBeNull()
    expect(deletedAtClerk).toEqual(['user_alice'])
    expect(await pg.query('select count(*)::int as n from cars').then((x) => x.rows)).toEqual([{ n: 0 }])
    const [u] = (await pg.query('select email, deleted_at from users')).rows as { email: null; deleted_at: Date }[]
    expect(u.email).toBeNull()
    expect(u.deleted_at).toBeInstanceOf(Date)
  })

  it('a token still valid after the delete can’t bring the account back, but can repeat the delete', async () => {
    await call(me.DELETE, 'DELETE')
    expect((await call(me.GET, 'GET')).status).toBe(410)
    expect((await call(carApi.PUT, 'PUT', { car: car('1', 1) })).status).toBe(410)
    expect((await call(me.DELETE, 'DELETE')).status).toBe(200)
  })
})
