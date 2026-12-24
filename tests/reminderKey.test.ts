import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The reminder key says whether the push server's copy of the reminders is current (car.pushFor, useAlertState). It
// mustn't change on its own when the best time to move or a trip ends, or the parked card says "Reminders off" while
// reminders are still scheduled (DODGER-259, DODGER-260).

vi.mock('idb-keyval', () => ({ get: async () => undefined, set: async () => {}, del: async () => {}, keys: async () => [] }))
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
vi.mock('../src/ui/planner.ts', () => ({ plan: () => new Promise(() => {}) }))

function storage() {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  }
}

const parkActionsPath = '../src/ui/parkActions.ts'
const moveWindowPath = '../src/ui/moveWindow.ts'
type Reminder = { kind: string; at: Date }

async function load() {
  vi.resetModules()
  const ls = storage()
  vi.stubGlobal('localStorage', ls)
  vi.stubGlobal('window', { addEventListener: () => {}, localStorage: ls })
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' })
  vi.stubGlobal('location', { origin: 'http://x', search: '' })
  const parking = await import('../src/store/parking.ts')
  const prefs = await import('../src/store/prefs.ts')
  prefs.usePrefs.getState().set({ home: [-73.97, 40.67] })
  // Through variables, as in saveSpotNow.test.ts: the node typecheck of tests/ can't follow the browser imports.
  const actions = (await import(/* @vite-ignore */ parkActionsPath)) as {
    reminderKey: (car: unknown) => string
    remindersFor: (car: unknown) => Reminder[]
  }
  const mw = (await import(/* @vite-ignore */ moveWindowPath)) as { bestMoveKey: (car: unknown) => string }
  return { parking, prefs, actions, mw }
}

const NOW = new Date('2027-03-01T17:00:00Z') // Mon noon in New York
const deadline = new Date('2027-03-03T14:00:00Z') // Wed 9 AM
const car = {
  id: 'car1',
  faceId: '1L',
  at: [-73.98, 40.67] as [number, number],
  place: 'Union Street',
  street: 'Union Street',
  parkedAt: new Date('2027-02-28T17:00:00Z'),
  deadline,
  deadlineKind: 'cleaning' as const,
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('reminderKey', () => {
  it('with no best time and no trip, is the key from before either existed', async () => {
    const { actions } = await load()
    expect(actions.reminderKey(car)).toBe(`car1|${deadline.toISOString()}|111|s2`)
  })

  it('stays the same when the best time to move ends', async () => {
    const { actions, mw } = await load()
    const start = new Date(NOW.getTime() + 60 * 60_000)
    const end = new Date(start.getTime() + 2 * 3600_000)
    const withBest = {
      ...car,
      bestMove: { for: mw.bestMoveKey(car), start: start.toISOString(), end: end.toISOString(), until: null },
    }
    const before = actions.reminderKey(withBest)
    expect(before).toContain(`|b${start.toISOString()}`)
    expect(actions.remindersFor(withBest).map((r) => r.kind)).toEqual(['best', 'nightBefore', 'soon', 'now'])

    vi.setSystemTime(new Date(end.getTime() + 90_000))
    expect(actions.reminderKey(withBest)).toBe(before)
    expect(actions.remindersFor(withBest).map((r) => r.kind)).toEqual(['nightBefore', 'soon', 'now'])
  })

  it('stays the same when the trip ends', async () => {
    const { actions, prefs } = await load()
    prefs.usePrefs.getState().set({ trip: { from: '2027-03-01', until: '2027-03-02' } })
    const before = actions.reminderKey(car)
    expect(before).toContain('|t2027-03-01~2027-03-02')
    vi.setSystemTime(new Date('2027-03-04T17:00:00Z'))
    expect(actions.reminderKey(car)).toBe(before)
  })

  it('the best time reminder follows the night-before choice', async () => {
    const { actions, mw, prefs } = await load()
    const start = new Date(NOW.getTime() + 60 * 60_000)
    const withBest = {
      ...car,
      bestMove: {
        for: mw.bestMoveKey(car),
        start: start.toISOString(),
        end: new Date(start.getTime() + 7200_000).toISOString(),
        until: null,
      },
    }
    prefs.usePrefs.getState().set({ alerts: { nightBefore: false, soon: true, now: true } })
    expect(actions.remindersFor(withBest).map((r) => r.kind)).toEqual(['soon', 'now'])
  })
})
