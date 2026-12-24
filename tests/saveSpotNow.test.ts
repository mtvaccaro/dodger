import { beforeEach, describe, expect, it, vi } from 'vitest'

// DODGER-248: Save spot saves at once. The two morning routes for the reminder links are planned afterwards, in the
// background, one at a time and behind any route the app is planning on screen.

const idb = vi.hoisted(() => ({ current: new Map<string, unknown>() }))
vi.mock('idb-keyval', () => ({
  get: async (k: string) => idb.current.get(k),
  set: async (k: string, v: unknown) => void idb.current.set(k, v),
  del: async (k: string) => void idb.current.delete(k),
  keys: async () => [...idb.current.keys()],
}))
vi.mock('../src/ui/analytics.ts', () => ({ track: () => {}, endDrive: () => null, secondsSinceFirstSeen: () => 0 }))
vi.mock('../src/ui/dataset.ts', () => ({
  loadDataset: async () => ({ blockFaces: [] }),
  ensureArea: async () => ({ blockFaces: [] }),
}))
vi.mock('../src/ui/notify.ts', () => ({ scheduleInApp: () => {}, downloadIcs: () => {} }))
vi.mock('../src/ui/push.ts', () => ({
  clearSpot: async () => {},
  pushStatus: () => 'off',
  setSyncing: () => {},
  syncSpot: async () => false,
}))
vi.mock('../src/ui/useParkGuess.ts', () => ({ clearOpenDrive: () => {} }))
vi.mock('../src/ui/platform.ts', () => ({ isIOS: false, isStandalone: () => false }))
vi.mock('../src/ui/liveAsp.ts', () => ({ refreshLiveAsp: async () => {} }))

/** Each plan the router was asked for, settled by the test. */
type Pending = { mode: string; resolve: (r: unknown) => void; reject: (e: Error) => void }
const plans = vi.hoisted(() => ({ list: [] as Pending[] }))
vi.mock('../src/ui/planner.ts', () => ({
  plan: (_p: unknown, input: { mode: string }) =>
    new Promise((resolve, reject) => plans.list.push({ mode: input.mode, resolve, reject })),
}))

function storage() {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  }
}

// Swept Mondays and Thursdays 9:00–10:30, so the spot gets a move time and the routes are planned.
const face = {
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
  rules: [{ kind: 'cleaning', anytime: false, days: [1, 4], start: 540, end: 630 }],
  disqualified: null,
  signCount: 0,
}
const route = (n: number) => ({ stops: [], polyline: [], totalM: n })
const tick = () => new Promise((r) => setTimeout(r, 0))
const parkActionsPath = '../src/ui/parkActions.ts'

async function load() {
  vi.resetModules()
  idb.current = new Map()
  plans.list = []
  const ls = storage()
  vi.stubGlobal('localStorage', ls)
  vi.stubGlobal('window', { addEventListener: () => {}, localStorage: ls })
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' })
  vi.stubGlobal('location', { origin: 'http://x', search: '' })
  const parking = await import('../src/store/parking.ts')
  const prefs = await import('../src/store/prefs.ts')
  prefs.usePrefs.getState().set({ home: [-73.97, 40.67] })
  // Through a variable, as in syncFixes.test.ts: the node typecheck of tests/ can't follow parkActions' browser imports.
  const actions = (await import(/* @vite-ignore */ parkActionsPath)) as {
    parkCar: (face: never, at: [number, number], alongM: undefined, walk: undefined) => Promise<void>
  }
  return { parking, actions }
}

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))

describe('Save spot', () => {
  it('saves the spot without waiting for the morning routes', async () => {
    const { parking, actions } = await load()
    // The router never answers: Save spot still finishes.
    await actions.parkCar(face as never, [-73.98, 40.67], undefined, undefined)
    const car = parking.useParking.getState().car
    expect(car?.faceId).toBe('1L')
    expect(car?.deadline).toBeInstanceOf(Date)
    expect(plans.list.map((p) => p.mode)).toEqual(['max'])
  })

  it('plans the two routes one after the other and keeps them for the car', async () => {
    const { parking, actions } = await load()
    await actions.parkCar(face as never, [-73.98, 40.67], undefined, undefined)
    plans.list[0].resolve(route(1))
    await tick()
    expect(plans.list.map((p) => p.mode)).toEqual(['max', 'quick'])
    plans.list[1].resolve(route(2))
    await tick()
    await tick()
    const pre = await parking.loadPrebaked()
    expect(pre?.carId).toBe(parking.useParking.getState().car?.id)
    expect(pre?.A).toEqual(route(1))
    expect(pre?.B).toEqual(route(2))
  })

  it('a failed plan leaves the spot as saved and keeps no routes', async () => {
    const { parking, actions } = await load()
    await actions.parkCar(face as never, [-73.98, 40.67], undefined, undefined)
    plans.list[0].reject(new Error('router down'))
    await tick()
    await tick()
    expect(parking.useParking.getState().car?.faceId).toBe('1L')
    expect(await parking.loadPrebaked()).toBeUndefined()
  })

  it('routes for a spot that changed while they were planned are dropped', async () => {
    const { parking, actions } = await load()
    await actions.parkCar(face as never, [-73.98, 40.67], undefined, undefined)
    const first = plans.list[0]
    // Saved again somewhere else before the first spot's routes came back.
    await new Promise((r) => setTimeout(r, 2))
    await actions.parkCar(face as never, [-73.99, 40.68], undefined, undefined)
    first.resolve(route(1))
    await tick()
    expect(plans.list.filter((p) => p.mode === 'quick')).toHaveLength(0)
    plans.list[1].resolve(route(3))
    await tick()
    plans.list[2].resolve(route(4))
    await tick()
    await tick()
    const pre = await parking.loadPrebaked()
    expect(pre?.carId).toBe(parking.useParking.getState().car?.id)
    expect(pre?.A).toEqual(route(3))
  })
})
