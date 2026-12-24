import { beforeEach, describe, expect, it, vi } from 'vitest'

// Data-handling fixes from the Dec 22 audit (DODGER-210, 211, 212, 214, 215, 216, 217), across two phones and the
// server. Harness from tests/sync.test.ts: a fake /api/me that keeps the server's rules.

const idb = vi.hoisted(() => ({ current: new Map<string, unknown>() }))
vi.mock('idb-keyval', () => ({
  get: async (k: string) => idb.current.get(k),
  set: async (k: string, v: unknown) => void idb.current.set(k, structuredClone(v)),
  del: async (k: string) => void idb.current.delete(k),
  keys: async () => [...idb.current.keys()],
}))

// For parkCar: everything around the store that needs a browser.
vi.mock('../src/ui/analytics.ts', () => ({ track: () => {}, endDrive: () => null, secondsSinceFirstSeen: () => 0 }))
const faces = vi.hoisted(() => ({ current: [] as unknown[] }))
vi.mock('../src/ui/dataset.ts', () => ({
  loadDataset: async () => ({ blockFaces: faces.current }),
  ensureArea: async () => ({ blockFaces: faces.current }),
}))
vi.mock('../src/ui/notify.ts', () => ({ scheduleInApp: () => {}, downloadIcs: () => {} }))
vi.mock('../src/ui/push.ts', () => ({
  clearSpot: async () => {},
  pushStatus: () => 'off',
  setSyncing: () => {},
  syncSpot: async () => false,
}))
vi.mock('../src/ui/planner.ts', () => ({ plan: async () => ({ stops: [], polyline: [], totalM: 0 }) }))
vi.mock('../src/ui/useParkGuess.ts', () => ({ clearOpenDrive: () => {} }))
vi.mock('../src/ui/platform.ts', () => ({ isIOS: false, isStandalone: () => false }))

type Row = {
  id: string
  data: Record<string, unknown>
  parkedAt: string
  leftAt: string | null
  ticket: boolean | null
}
const srv = {
  prefs: null as { data: unknown; updatedAt: string } | null,
  cars: new Map<string, Row>(),
  down: false,
  status: 0,
}
const token = 'tok'
const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function fakeFetch(url: string, init: RequestInit = {}) {
  const method = init.method ?? 'GET'
  if (srv.down) throw new TypeError('offline')
  if (srv.status) return respond(srv.status, { error: 'x' })
  if ((init.headers as Record<string, string>)?.authorization !== `Bearer ${token}`)
    return respond(401, { error: 'sign in' })
  const b = init.body ? JSON.parse(init.body as string) : {}
  const current = () => [...srv.cars.values()].find((r) => !r.leftAt)
  const out = (r: Row) => ({ ...r.data, id: r.id })
  if (method === 'GET') {
    const history = [...srv.cars.values()]
      .filter((r) => r.leftAt)
      .map((r) => ({ ...out(r), leftAt: r.leftAt, ticket: r.ticket }))
    const c = current()
    return respond(200, {
      user: { id: 'u1', email: 'a@b.co' },
      prefs: srv.prefs,
      car: c ? out(c) : null,
      history,
      nextBefore: null,
    })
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
      // The real server (writeCar) retires the old car with ticket unknown.
      Object.assign(c, { leftAt: b.car.parkedAt, ticket: null })
    }
    srv.cars.set(b.car.id, { id: b.car.id, data: b.car, parkedAt: b.car.parkedAt, leftAt: null, ticket: null })
    return respond(200, { car: b.car })
  }
  if (url === '/api/me/car/leave') {
    const r = srv.cars.get(b.id)
    if (r && !r.leftAt) Object.assign(r, { leftAt: b.leftAt, ticket: b.ticket })
    else if (r && r.ticket === null) r.ticket = b.ticket
    else if (!r)
      srv.cars.set(b.id, { id: b.id, data: b.car, parkedAt: b.car.parkedAt, leftAt: b.leftAt, ticket: b.ticket })
    // Like the real leaveCar, a car the server already moved to history keeps its record ('already'), but takes a
    // ticket answer when its ticket is unknown.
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

const on: Record<string, (() => void)[]> = {}
const listen = (type: string, f: () => void) => void (on[type] ??= []).push(f)
const doc = { addEventListener: listen, visibilityState: 'visible' }
const hide = () => {
  doc.visibilityState = 'hidden'
  on.visibilitychange?.forEach((f) => f())
}

async function device(signedIn = true) {
  vi.resetModules()
  idb.current = new Map()
  const ls = storage()
  vi.stubGlobal('localStorage', ls)
  for (const k of Object.keys(on)) delete on[k]
  vi.stubGlobal('window', { addEventListener: listen, localStorage: ls })
  vi.stubGlobal('document', doc)
  doc.visibilityState = 'visible'
  vi.stubGlobal('location', { origin: 'http://x', search: '' })
  if (signedIn) localStorage.setItem('dodger.session', JSON.stringify({ token, user: { id: 'u1', email: 'a@b.co' } }))
  const parking = await import('../src/store/parking.ts')
  const prefs = await import('../src/store/prefs.ts')
  const session = await import('../src/store/session.ts')
  const sync = await import('../src/store/sync.ts')
  await new Promise<void>((r) =>
    parking.useParking.persist.hasHydrated() ? r() : parking.useParking.persist.onFinishHydration(() => r()),
  )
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
const parkActionsPath = '../src/ui/parkActions.ts'
const face = () => ({
  id: '1L',
  segment: 1,
  side: 'L' as const,
  name: 'Union Street',
  from: '6th Avenue',
  to: '7th Avenue',
  curbM: 100,
  usableM: 90,
  hydrants: 1,
  density: 10,
  rules: [] as unknown[],
  disqualified: null,
  signCount: 0,
})
const tick = () => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  srv.prefs = null
  faces.current = []
  srv.cars.clear()
  srv.down = false
  srv.status = 0
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
})

describe('sync fixes', () => {
  it('prefs changed while the session was expired reach the server after signing in again', async () => {
    const a = await device()
    a.sync.startSync()
    a.prefs.getState().set({ onboarded: true, home: [-73.97, 40.66] })
    await a.sync.syncNow()
    expect(srv.prefs?.data).toMatchObject({ home: [-73.97, 40.66] })

    // The session ends (401): the app keeps working on the device.
    srv.status = 401
    await a.sync.syncNow()
    expect(a.session.useSession.getState().status).toBe('expired')
    srv.status = 0
    await tick()
    // A new home while expired.
    a.prefs.getState().set({ home: [-73.99, 40.68] })
    await tick()

    // Same person signs in again.
    a.session.setSession({ token, user: { id: 'u1', email: 'a@b.co' } })
    await a.sync.syncNow()
    expect(srv.prefs?.data).toMatchObject({ home: [-73.99, 40.68] })
    expect(a.prefs.getState().home).toEqual([-73.99, 40.68])
  })

  it('a car edited while the session was expired reaches the server after signing in again', async () => {
    const a = await device()
    a.sync.startSync()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10))
    await tick()
    await a.sync.syncNow()
    srv.status = 401
    await a.sync.syncNow()
    expect(a.session.useSession.getState().status).toBe('expired')
    srv.status = 0
    // Reminders off for this spot, while expired.
    a.parking.getState().updateCar({ alertsOff: true })
    await tick()
    a.session.setSession({ token, user: { id: 'u1', email: 'a@b.co' } })
    await a.sync.syncNow()
    expect(srv.cars.get('c')?.data.alertsOff).toBe(true)
    expect(a.parking.getState().car?.alertsOff).toBe(true)
  })

  it('a ticket answered on Moved the car survives another phone saving a newer car first', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c1', 10))
    await a.sync.syncNow()
    // A, offline: Moved the car, "Yes, ticketed".
    srv.down = true
    a.parking.getState().leave(true)
    await a.sync.syncNow()
    srv.down = false
    // Meanwhile phone B parks a new car: the server retires c1 with ticket unknown.
    srv.cars.set('c2', {
      id: 'c2',
      data: { ...car('c2', 20), parkedAt: T(20).toISOString() },
      parkedAt: T(20).toISOString(),
      leftAt: null,
      ticket: null,
    })
    Object.assign(srv.cars.get('c1')!, { leftAt: T(20).toISOString(), ticket: null })
    // A comes back online.
    await a.sync.syncNow()
    expect(a.parking.getState().history.find((m) => m.id === 'c1')?.ticket).toBe(true)
    expect(srv.cars.get('c1')?.ticket).toBe(true)
  })

  it('a reminder change made on another phone (this spot’s reminders off) makes this phone reschedule', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10))
    await a.sync.syncNow()

    const b = await device()
    const reschedule = vi.fn()
    b.sync.onRemoteParking(reschedule)
    await b.sync.syncNow()
    expect(b.parking.getState().car?.id).toBe('c')
    reschedule.mockClear()

    // On A: reminders off for this spot.
    srv.cars.get('c')!.data = { ...srv.cars.get('c')!.data, alertsOff: true }
    await b.sync.syncNow()
    expect(b.parking.getState().car?.alertsOff).toBe(true)
    // B's own push spot is still scheduled for the old reminders: something has to call syncReminders on B.
    expect(reschedule).toHaveBeenCalled()
  })

  it('a move time changed on another phone (same car) makes this phone reschedule', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10))
    await a.sync.syncNow()
    const b = await device()
    const reschedule = vi.fn()
    b.sync.onRemoteParking(reschedule)
    await b.sync.syncNow()
    reschedule.mockClear()
    // A applied a 311 suspension: the deadline moved a week out.
    srv.cars.get('c')!.data = { ...srv.cars.get('c')!.data, deadline: T(10 + 30 + 168).toISOString() }
    await b.sync.syncNow()
    expect(b.parking.getState().car?.deadline).toEqual(T(10 + 30 + 168))
    expect(reschedule).toHaveBeenCalled()
  })

  it('reminder kinds changed on another phone make this phone reschedule; an unrelated pref doesn’t', async () => {
    const a = await device()
    a.sync.startSync()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10))
    await a.sync.syncNow()
    const b = await device()
    const reschedule = vi.fn()
    b.sync.onRemoteParking(reschedule)
    await b.sync.syncNow()
    reschedule.mockClear()

    srv.prefs = {
      data: { ...(srv.prefs!.data as object), expandRed: true },
      updatedAt: new Date(Date.now() + 1000).toISOString(),
    }
    await b.sync.syncNow()
    expect(b.prefs.getState().expandRed).toBe(true)
    expect(reschedule).not.toHaveBeenCalled()

    srv.prefs = {
      data: { ...(srv.prefs!.data as object), alerts: { nightBefore: false, soon: true, now: true } },
      updatedAt: new Date(Date.now() + 2000).toISOString(),
    }
    await b.sync.syncNow()
    expect(b.prefs.getState().alerts.nightBefore).toBe(false)
    expect(reschedule).toHaveBeenCalledTimes(1)

    // A trip set on another phone changes the trip reminder here (DODGER-260).
    srv.prefs = {
      data: { ...(srv.prefs!.data as object), trip: { from: '2099-01-02', until: '2099-01-05' } },
      updatedAt: new Date(Date.now() + 3000).toISOString(),
    }
    await b.sync.syncNow()
    expect(b.prefs.getState().trip?.from).toBe('2099-01-02')
    expect(reschedule).toHaveBeenCalledTimes(2)
  })

  it('Moved the car reaches the server right away, without waiting for changes to settle', async () => {
    const a = await device()
    a.sync.startSync()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10))
    await tick()
    await a.sync.syncNow()
    expect(srv.cars.get('c')?.leftAt).toBeNull()
    a.parking.getState().leave(false)
    await tick()
    await tick()
    expect(srv.cars.get('c')?.leftAt).not.toBeNull()
  })

  it('a change still waiting to sync is sent when the app goes to the background', async () => {
    const a = await device()
    a.sync.startSync()
    a.prefs.getState().set({ onboarded: true })
    await a.sync.syncNow()
    await tick()
    a.prefs.getState().set({ home: [-73.99, 40.68] })
    await tick()
    expect(srv.prefs?.data).not.toMatchObject({ home: [-73.99, 40.68] })
    hide()
    await tick()
    await tick()
    expect(srv.prefs?.data).toMatchObject({ home: [-73.99, 40.68] })
  })

  it('a spot corrected with My car is somewhere else is the same stay on both phones, not a move', async () => {
    const a = await device()
    a.sync.startSync()
    a.prefs.getState().set({ onboarded: true })
    // A's own parkActions, imported before B's modules replace them.
    const { correctCar } = (await import(/* @vite-ignore */ parkActionsPath)) as {
      correctCar: (f: unknown, at: [number, number], alongM: undefined, walk: undefined) => Promise<void>
    }
    await a.parking.getState().park({ ...car('c', 10), pushFor: 'c|old' })
    await a.sync.syncNow()
    const b = await device()
    const reschedule = vi.fn()
    b.sync.onRemoteParking(reschedule)
    await b.sync.syncNow()
    reschedule.mockClear()

    // On A: the car was on another block all along (swept Mondays and Thursdays 9–10:30 AM).
    const moved = {
      ...face(),
      id: '7R',
      name: 'Carroll Street',
      rules: [{ kind: 'cleaning', anytime: false, days: [1, 4], start: 540, end: 630 }],
    }
    faces.current = [moved]
    await correctCar(moved, [-73.99, 40.68], undefined, undefined)
    const fixed = a.parking.getState().car!
    expect(fixed).toMatchObject({
      id: 'c',
      parkedAt: T(10),
      faceId: '7R',
      street: 'Carroll Street',
      at: [-73.99, 40.68],
    })
    expect(fixed.deadline!.getTime()).toBeGreaterThan(Date.now())
    expect(fixed.pushFor).toBeUndefined()
    expect(a.parking.getState().history).toEqual([])
    await a.sync.syncNow()
    expect([...srv.cars.values()].map((r) => [r.id, r.leftAt])).toEqual([['c', null]])

    expect(srv.cars.get('c')?.data).toMatchObject({ faceId: '7R', parkedAt: T(10).toISOString() })

    // B takes it as an edit to the same car: no move there either, and its reminders follow the new block. (The two
    // phones share one localStorage here: B never changed its car, so nothing of B's is waiting to go up.)
    localStorage.setItem(
      'dodger.sync',
      JSON.stringify({ ...JSON.parse(localStorage.getItem('dodger.sync')!), carDirty: false }),
    )
    await b.sync.syncNow()
    expect(b.parking.getState().car).toMatchObject({ id: 'c', faceId: '7R', parkedAt: T(10) })
    expect(b.parking.getState().history).toEqual([])
    expect(reschedule).toHaveBeenCalled()
  })

  it('the same car on another block with the same move time still makes the other phone reschedule', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('c', 10))
    await a.sync.syncNow()
    const b = await device()
    const reschedule = vi.fn()
    b.sync.onRemoteParking(reschedule)
    await b.sync.syncNow()
    reschedule.mockClear()
    srv.cars.get('c')!.data = { ...srv.cars.get('c')!.data, faceId: 'f2', place: 'Carroll Street' }
    await b.sync.syncNow()
    expect(b.parking.getState().car?.faceId).toBe('f2')
    expect(reschedule).toHaveBeenCalled()
  })

  it('“It’s still there” after the move time passed works out the next one', async () => {
    const d = await device(false)
    const { nextDeadlineAfterPassed } = (await import(/* @vite-ignore */ parkActionsPath)) as {
      nextDeadlineAfterPassed: (id: string) => Promise<void>
    }
    // Swept Mondays and Thursdays 9–10:30 AM.
    faces.current = [
      { ...face(), id: 'f1', rules: [{ kind: 'cleaning', anytime: false, days: [1, 4], start: 540, end: 630 }] },
    ]
    const passed = {
      ...car('c', 0),
      parkedAt: new Date(Date.now() - 50 * 3600_000),
      deadline: new Date(Date.now() - 2 * 3600_000),
    }
    await d.parking.getState().park(passed)
    await nextDeadlineAfterPassed('c')
    const now = d.parking.getState().car!
    expect(now.deadline!.getTime()).toBeGreaterThan(Date.now())
    expect(now.deadline!.getTime()).toBeLessThan(Date.now() + 5 * 86_400_000)
    expect(now.deadlineKind).toBe('cleaning')
    // A move time still ahead is left alone.
    const ahead = now.deadline
    await nextDeadlineAfterPassed('c')
    expect(d.parking.getState().car!.deadline).toEqual(ahead)
  })

  it('saving a new spot while parked files the old car in history (signed out)', async () => {
    const d = await device(false)
    // A path in a variable keeps the UI module (Vite types) out of this project's typecheck.
    const { parkCar } = (await import(/* @vite-ignore */ parkActionsPath)) as {
      parkCar: (face: unknown, at: [number, number], alongM?: number, walk?: unknown) => Promise<void>
    }
    const f = {
      id: '1L',
      segment: 1,
      side: 'L' as const,
      name: 'Union Street',
      from: '6th Avenue',
      to: '7th Avenue',
      curbM: 100,
      usableM: 90,
      hydrants: 1,
      density: 10,
      rules: [],
      disqualified: null,
      signCount: 0,
    }
    await d.parking.getState().park(car('old', 1))
    // Find a spot from the parked card, drive, Save spot: no Moved the car in between.
    await parkCar(f, [-73.98, 40.67], undefined, undefined)
    const { car: now, history } = d.parking.getState()
    expect(now?.id).not.toBe('old')
    expect(history.map((m) => m.id)).toContain('old')
    expect(history.find((m) => m.id === 'old')?.leftAt).toEqual(now!.parkedAt)
  })

  it('signed in, the old car reaches the server as a move with the same leave time', async () => {
    const a = await device()
    a.prefs.getState().set({ onboarded: true })
    await a.parking.getState().park(car('old', 1))
    await a.sync.syncNow()
    await a.parking.getState().park(car('new', 5))
    await a.sync.syncNow()
    expect(srv.cars.get('old')?.leftAt).toBe(T(5).toISOString())
    expect(srv.cars.get('new')?.leftAt).toBeNull()
    expect(a.parking.getState().history.map((m) => m.id)).toEqual(['old'])
  })
})
