import { beforeEach, describe, expect, it, vi } from 'vitest'

// The app's side of push (src/ui/push.ts): a cancel that can't reach the server (Moved the car offline) is kept and
// sent again when the phone is back online or Dodger returns to the front, until it gets through (DODGER-214).

const store = new Map<string, string>()
const ls = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
}
const on: Record<string, (() => void)[]> = {}
const listen = (type: string, f: () => void) => void (on[type] ??= []).push(f)
const fire = (type: string) => on[type]?.forEach((f) => f())
vi.stubGlobal('localStorage', ls)
vi.stubGlobal('location', { search: '', origin: 'http://x' })
vi.stubGlobal('window', { localStorage: ls, addEventListener: listen })
const doc = { visibilityState: 'visible', addEventListener: listen }
vi.stubGlobal('document', doc)
vi.mock('../src/ui/platform.ts', () => ({ isStandalone: () => false, platform: 'desktop', pushSupported: () => false }))

const net = { down: false, calls: [] as string[] }
vi.stubGlobal(
  'fetch',
  vi.fn(async (url: string, init: RequestInit = {}) => {
    if (net.down) throw new TypeError('offline')
    net.calls.push(`${init.method} ${url}`)
    return new Response('{"ok":true}', { status: 200 })
  }),
)

// A computed path, so the Node typecheck doesn't follow push.ts into Vite's types.
const pushPath = '../src/ui/push' + '.ts'
const push = (await import(/* @vite-ignore */ pushPath)) as {
  clearSpot: () => Promise<boolean>
}
const settle = () => new Promise((r) => setTimeout(r, 5))

describe('a reminder cancel that can’t get through', () => {
  beforeEach(() => {
    store.clear()
    // Subscribed on this phone.
    store.set('dodger.push', JSON.stringify({ endpoint: 'https://push.example/x', at: 1 }))
    net.down = false
    net.calls.length = 0
  })

  it('is sent again when the phone is back online, and only until it gets through', async () => {
    net.down = true
    expect(await push.clearSpot()).toBe(false)
    net.down = false
    fire('online')
    await settle()
    expect(net.calls).toEqual(['DELETE /api/push/spot'])
    fire('online')
    await settle()
    expect(net.calls).toEqual(['DELETE /api/push/spot'])
  })

  it('is sent again when Dodger comes back to the front', async () => {
    net.down = true
    await push.clearSpot()
    net.down = false
    doc.visibilityState = 'visible'
    fire('visibilitychange')
    await settle()
    expect(net.calls).toEqual(['DELETE /api/push/spot'])
  })

  it('goes once it got through: nothing is retried', async () => {
    expect(await push.clearSpot()).toBe(true)
    fire('online')
    await settle()
    expect(net.calls).toEqual(['DELETE /api/push/spot'])
  })
})
