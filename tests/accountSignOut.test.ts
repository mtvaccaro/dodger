import { beforeEach, describe, expect, it, vi } from 'vitest'

// Signing out or deleting the account must stop the old spot's reminders: in-app timers and this device's spot on
// the push server.
const calls: string[] = []
const store = new Map<string, string>()
const ls = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
}
vi.stubGlobal('localStorage', ls)
vi.stubGlobal('sessionStorage', ls)
vi.stubGlobal('window', { localStorage: ls, location: { search: '' }, addEventListener() {} })
vi.stubGlobal('location', { search: '' })
vi.stubGlobal('document', { visibilityState: 'visible', addEventListener() {} })

vi.mock('idb-keyval', () => ({ get: async () => undefined, set: async () => {}, del: async () => {}, keys: async () => [] }))
vi.mock('../src/ui/analytics.ts', () => ({ track: () => {} }))
vi.mock('../src/ui/notify.ts', () => ({ scheduleInApp: (r: unknown[]) => void calls.push(`timers:${r.length}`) }))
vi.mock('../src/ui/push.ts', () => ({
  clearSpot: async (o?: { unlink?: boolean }) => void calls.push(o?.unlink ? 'device unlinked' : 'server spot cleared'),
}))
vi.mock('../src/store/sync.ts', () => ({
  clearAccountData: async () => void calls.push('data cleared'),
  syncNow: async () => true,
}))
vi.mock('../src/store/session.ts', async (orig) => ({
  ...(await orig<typeof import('../src/store/session.ts')>()),
  signOut: async () => void calls.push('signed out'),
}))

const { setSession } = await import('../src/store/session.ts')
// A computed path, so the Node typecheck doesn't follow account.ts into the browser-only modules it imports.
const accountPath = '../src/ui/account' + '.ts'
const { signOutHere, deleteAccountHere, DEV_FAKE_TOKEN } = (await import(/* @vite-ignore */ accountPath)) as {
  signOutHere: () => Promise<boolean>
  deleteAccountHere: () => Promise<boolean>
  DEV_FAKE_TOKEN: string
}

describe('leaving the account stops the old spot’s reminders', () => {
  beforeEach(() => {
    calls.length = 0
    setSession({ token: DEV_FAKE_TOKEN, user: { id: 'u', email: 'a@b.co' } })
  })

  it('sign out: data, then in-app timers, then the push server’s spot', async () => {
    expect(await signOutHere()).toBe(true)
    expect(calls).toEqual(['signed out', 'data cleared', 'timers:0', 'server spot cleared'])
  })

  it('sign out with a real session: off the account on the server first, while the session still works', async () => {
    setSession({ token: 'real', user: { id: 'u', email: 'a@b.co' } })
    expect(await signOutHere()).toBe(true)
    expect(calls).toEqual(['device unlinked', 'signed out', 'data cleared', 'timers:0', 'server spot cleared'])
  })

  it('delete account: the same', async () => {
    expect(await deleteAccountHere()).toBe(true)
    expect(calls).toEqual(['data cleared', 'timers:0', 'server spot cleared'])
  })
})
