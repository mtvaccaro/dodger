import { beforeEach, describe, expect, it, vi } from 'vitest'

// The sync loop (src/store/sync.ts) against a fake /api/me that keeps the server's rules: last write wins for prefs,
// one current car (the later one), moves are kept by id. Each "device" is a fresh copy of the stores with its own
// localStorage and IndexedDB.

const idb = vi.hoisted(() => ({ current: new Map<string, unknown>() }))
vi.mock('idb-keyval', () => ({
  get: async (k: string) => idb.current.get(k),
  set: async (k: string, v: unknown) => void idb.current.set(k, structuredClone(v)),
  del: async (k: string) => void idb.current.delete(k),
  keys: async () => [...idb.current.keys()],
}))

type Row = { id: string; data: Record<string, unknown>; parkedAt: string; leftAt: string | null; ticket: boolean | null }
const srv = {
  prefs: null as { data: unknown; updatedAt: string } | null,
  cars: new Map<string, Row>(),
  calls: [] as string[],
  down: false,
  status: 0,
}
const token = 'tok'

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

async function fakeFetch(url: string, init: RequestInit = {}) {
  const method = init.method ?? 'GET'
  srv.calls.push(`${method} ${url.split('?')[0]}`)
  if (srv.down) throw new TypeError('offline')
  if (srv.status) return respond(srv.status, { error: 'x' })
  if ((init.headers as Record<string, string>)?.authorization !== `Bearer ${token}`) return respond(401, { error: 'sign in' })
  const b = init.body ? JSON.parse(init.body as string) : {}
  const current = () => [...srv.cars.values()].find((r) => !r.leftAt)
  const out = (r: Row) => ({ ...r.data, id: r.id })
  if (method === 'GET') {
    const history = [...srv.cars.values()]
      .filter((r) => r.leftAt)
      .sort((a, b) => b.leftAt!.localeCompare(a.leftAt!))
      .map((r) => ({ ...out(r), leftAt: r.leftAt, ticket: r.ticket }))
    const c = current()
    return respond(200, { user: { id: 'u1', email: 'a@b.co' }, prefs: srv.prefs, car: c ? out(c) : null, history, nextBefore: null })
  }
  if (url === '/api/me/prefs') {
    const saved = !srv.prefs || srv.prefs.updatedAt < b.updatedAt
    if (saved) srv.prefs = { data: b.data, updatedAt: b.updatedAt }
    return respond(200, { saved, prefs: srv.prefs })
  }
  if (url === '/api/me/car') {
    const c = current()
    const had = srv.cars.get(b.car.id)
    if (had?.leftAt) return respond(409, { error: 'car already left', car: c ? out(c) : null })
    if (c && c.id !== b.car.id) {
      if (c.parkedAt > b.car.parkedAt) return respond(409, { error: 'newer car on server', car: out(c) })
      c.leftAt = b.car.parkedAt
    }
    srv.cars.set(b.car.id, { id: b.car.id, data: b.car, parkedAt: b.car.parkedAt, leftAt: null, ticket: null })
    return respond(200, { car: b.car })
  }
  if (url === '/api/me/car/leave') {
    const r = srv.cars.get(b.id)
    if (r && !r.leftAt) Object.assign(r, { leftAt: b.leftAt, ticket: b.ticket })
    else if (!r) srv.cars.set(b.id, { id: b.id, data: b.car, parkedAt: b.car.parkedAt, leftAt: b.leftAt, ticket: b.ticket })
    return respond(200, { result: 'ok' })
  }
  return respond(404, {})
}

function storage() {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  }
}

/** A device: fresh modules, storage and IndexedDB. */
async function device(signedIn = true) {
  vi.resetModules()
  idb.current = new Map()
  const ls = storage()
  vi.stubGlobal('localStorage', ls)
  vi.stubGlobal('window', { addEventListener: () => {}, localStorage: ls })
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' })
  if (signedIn) localStorage.setItem('dodger.session', JSON.stringify({ token, user: { id: 'u1', email: 'a@b.co' } }))
  const parking = await import('../src/store/parking.ts')
  const prefs = await import('../src/store/prefs.ts')
  const session = await import('../src/store/session.ts')
  const sync = await import('../src/store/sync.ts')
  await new Promise<void>((r) => (parking.useParking.persist.hasHydrated() ? r() : parking.useParking.persist.onFinishHydration(() => r())))
  return { parking: parking.useParking, prefs: prefs.usePrefs, session, sync }
}

const T = (h: number) => new Date(Date.UTC(2026, 11, 1, h))
const car = (id: string, h: number) => ({
  id,
  at: [-73.98, 40.67] as [number, number],
  faceId: 'f1',
  place: 'Union Street',
  parkedAt: T(h),
  deadline: T(h + 30),
  deadlineKind: 'cleaning' as const,
  walkMinutes: 4,
  runwayHours: 30,
  hasPhoto: false,
})

beforeEach(() => {
  srv.prefs = null
  srv.cars.clear()
  srv.calls.length = 0
  srv.down = false
  srv.status = 0
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
})

describe('sync', () => {
  it('does nothing signed out', async () => {
    const d = await device(false)
    d.sync.startSync()
    d.prefs.getState().set({ expandRed: true })
    await d.parking.getState().park(car('c', 1))
    await d.sync.syncNow()
    expect(srv.calls).toEqual([])
  })

  it('first sign-in uploads this device’s data, and a second device gets it', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true, home: [-73.97, 40.66], expandRed: true })
    a.parking.setState({ history: [{ ...car('m1', 1), leftAt: T(5), ticket: true }] })
    await a.parking.getState().park(car('c', 10), new Blob(['photo']))
    await a.sync.syncNow()
    expect(srv.prefs?.data).toMatchObject({ onboarded: true, expandRed: true, home: [-73.97, 40.66] })
    expect(srv.cars.get('c')).toMatchObject({ leftAt: null, parkedAt: T(10).toISOString() })
    expect(srv.cars.get('c')!.data).not.toHaveProperty('hasPhoto')
    expect(srv.cars.get('m1')).toMatchObject({ leftAt: T(5).toISOString(), ticket: true })

    const b = await device()
    expect(b.prefs.getState().onboarded).toBe(false)
    await b.sync.syncNow()
    expect(b.prefs.getState()).toMatchObject({ onboarded: true, expandRed: true, home: [-73.97, 40.66] })
    expect(b.parking.getState().car).toMatchObject({ id: 'c', hasPhoto: false })
    expect(b.parking.getState().car!.parkedAt).toEqual(T(10))
    expect(b.parking.getState().history.map((m) => [m.id, m.ticket])).toEqual([['m1', true]])
  })

  it('a change on one device reaches the other: park, then move', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    a.sync.startSync()
    await a.parking.getState().park(car('c', 10))
    await a.sync.syncNow()
    const b = await device()
    await b.sync.syncNow()
    expect(b.parking.getState().car?.id).toBe('c')

    b.parking.getState().leave(true)
    await b.sync.syncNow()
    expect(srv.cars.get('c')).toMatchObject({ ticket: true })

    // Back on device A (its stores are gone with resetModules, so check through a third copy of the server's view).
    const c = await device()
    await c.sync.syncNow()
    expect(c.parking.getState().car).toBeNull()
    expect(c.parking.getState().history.map((m) => m.id)).toEqual(['c'])
  })

  it('offline: nothing local changes, and the next sync uploads', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    a.sync.startSync()
    await a.parking.getState().park(car('c', 10))
    srv.down = true
    await a.sync.syncNow()
    expect(a.parking.getState().car?.id).toBe('c')
    expect(srv.cars.size).toBe(0)
    srv.down = false
    await a.sync.syncNow()
    expect(srv.cars.get('c')?.leftAt).toBeNull()
  })

  it('a rejected session stops syncing and keeps the data on the device', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10))
    srv.status = 401
    await a.sync.syncNow()
    expect(a.session.useSession.getState().status).toBe('expired')
    expect(a.parking.getState().car?.id).toBe('c')
    srv.calls.length = 0
    await a.sync.syncNow()
    expect(srv.calls).toEqual([])
  })

  it('clearAccountData leaves a signed-out first run', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10), new Blob(['photo']))
    await a.session.signOut()
    await a.sync.clearAccountData()
    expect(a.prefs.getState().onboarded).toBe(false)
    expect(a.parking.getState().car).toBeNull()
    expect(idb.current.has('photo:c')).toBe(false)
    expect(localStorage.getItem('dodger.session')).toBeNull()
  })
})
