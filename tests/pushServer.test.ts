import { beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory stand-ins for Upstash Redis, QStash and web-push.
const kv = new Map<string, unknown>()
const zset = new Map<string, number>()
const published: { body: { id: string; version: string; kind: string }; notBefore: number; id: string }[] = []
const cancelled: string[] = []
const sent: { endpoint: string; payload: Record<string, unknown> }[] = []
let pushStatusCode = 201

vi.mock('@upstash/redis', () => ({
  Redis: class {
    async get(k: string) {
      return kv.get(k) ?? null
    }
    async set(k: string, v: unknown, o?: { nx?: boolean }) {
      if (o?.nx && kv.has(k)) return null
      kv.set(k, structuredClone(v))
      return 'OK'
    }
    async del(k: string) {
      kv.delete(k)
    }
    async incr(k: string) {
      const n = ((kv.get(k) as number) ?? 0) + 1
      kv.set(k, n)
      return n
    }
    async expire() {}
    async zadd(_: string, { score, member }: { score: number; member: string }) {
      zset.set(member, score)
    }
    async zrem(_: string, ...m: string[]) {
      m.forEach((x) => zset.delete(x))
    }
    async zrange(_: string, min: number, max: number) {
      return [...zset]
        .filter(([, s]) => s >= min && s <= max)
        .sort((a, b) => a[1] - b[1])
        .flatMap(([m, s]) => [m, s])
    }
  },
}))
vi.mock('@upstash/qstash', () => ({
  Client: class {
    messages = { cancel: async (ids: string[]) => void cancelled.push(...ids) }
    async publishJSON(o: { body: (typeof published)[0]['body']; notBefore: number }) {
      const id = `msg${published.length}`
      published.push({ ...o, id })
      return { messageId: id }
    }
  },
  Receiver: class {},
}))
// Named exports only, like the real web-push 4 (it has no default export).
vi.mock('web-push', () => ({
  setVapidDetails() {},
  async sendNotification(sub: { endpoint: string }, payload: string) {
    if (pushStatusCode >= 400) throw Object.assign(new Error('push'), { statusCode: pushStatusCode })
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) })
  },
}))

const lib = await import('../api/_lib/push.js')

const ID = '6f1c2b0e-8a8e-4c1f-9a3e-2b9f4f1d7c11'
const HOUR = 3600_000
const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'p', auth: 'a' } }

function spot(deadlineInHours: number) {
  const deadline = Date.now() + deadlineInHours * HOUR
  const at = (h: number) => new Date(deadline - h * HOUR).toISOString()
  return {
    version: `v${deadlineInHours}`,
    carId: 'car1',
    faceId: '12R',
    label: '6th Avenue, 3rd Street → 4th Street, west side',
    deadline: new Date(deadline).toISOString(),
    reminders: [
      { kind: 'nightBefore' as const, at: at(13), title: 'Move by 9', body: 'b', path: '/app/' },
      { kind: 'soon' as const, at: at(0.75), title: 'Sweeper in 45', body: 'b', path: '/app/?route=A' },
      { kind: 'now' as const, at: at(10 / 60), title: '10 minutes left', body: 'b', path: '/app/?route=A' },
    ],
    queued: [],
    waiting: [],
  }
}

beforeEach(() => {
  kv.clear()
  zset.clear()
  published.length = 0
  cancelled.length = 0
  sent.length = 0
  pushStatusCode = 201
})

async function park(hours: number) {
  const s = await lib.schedule(ID, spot(hours))
  await lib.putDevice(ID, { sub, platform: 'ios', standalone: true, createdAt: '', updatedAt: '', spot: s })
  return s
}

describe('push scheduling', () => {
  it('queues reminders within 7 days with QStash at their exact time, plus a cleanup at the deadline', async () => {
    const s = await park(48)
    expect(published.map((p) => p.body.kind)).toEqual(['nightBefore', 'soon', 'now', 'cleanup'])
    expect(published[1].notBefore).toBe(Math.ceil(Date.parse(s.reminders[1].at) / 1000))
    expect(s.waiting).toEqual([])
  })

  it('holds reminders beyond QStash’s 7-day limit until the daily cron', async () => {
    await park(19 * 24)
    expect(published).toHaveLength(0)
    expect(zset.size).toBe(4)
    expect(await lib.promoteDue()).toEqual({ promoted: 0, dropped: 0 })
    // Twelve days later the cron hands them over.
    vi.useFakeTimers({ now: Date.now() + 13 * 24 * HOUR, toFake: ['Date'] })
    expect(await lib.promoteDue()).toEqual({ promoted: 4, dropped: 0 })
    vi.useRealTimers()
    expect(zset.size).toBe(0)
    expect((await lib.getDevice(ID))!.spot!.queued).toHaveLength(4)
  })

  it('sends each reminder once, and drops one for a spot that has since changed', async () => {
    const s = await park(48)
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'soon' })).toBe('sent')
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'soon' })).toBe('duplicate')
    expect(sent).toHaveLength(1)
    expect(sent[0].payload).toMatchObject({ title: 'Sweeper in 45', url: '/app/?route=A', deviceId: ID })
    // Re-parked: the old version's messages are cancelled, and any that slip through do nothing.
    await lib.unschedule(s)
    expect(cancelled).toEqual(s.queued)
    await park(72)
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'now' })).toBe('stale')
  })

  it('forgets the spot at the deadline but keeps the subscription', async () => {
    const s = await park(48)
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'cleanup' })).toBe('sent')
    const d = await lib.getDevice(ID)
    expect(d?.spot).toBeUndefined()
    expect(d?.sub.endpoint).toBe(sub.endpoint)
  })

  it('deletes the device when the push service says the subscription is gone', async () => {
    const s = await park(48)
    pushStatusCode = 410
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'now' })).toBe('gone')
    expect(await lib.getDevice(ID)).toBeNull()
  })

  it('snoozes a reminder 10 minutes, up to three times, but never the 10-minute one', async () => {
    const s = await park(48)
    published.length = 0
    expect(await lib.snooze(ID, s.version, 'now')).toBe(false)
    expect(published).toHaveLength(0)
    for (let i = 0; i < 3; i++) expect(await lib.snooze(ID, s.version, 'soon')).toBe(true)
    expect(await lib.snooze(ID, s.version, 'soon')).toBe(false)
    expect(published.map((p) => p.body.kind)).toEqual(['soon', 'soon', 'soon'])
  })

  it('schedules and sends only the reminders the device chose', async () => {
    const s = await lib.schedule(ID, { ...spot(48), kinds: { nightBefore: false, soon: true, now: false } })
    expect(published.map((p) => p.body.kind)).toEqual(['soon', 'cleanup'])
    await lib.putDevice(ID, { sub, platform: 'ios', standalone: true, createdAt: '', updatedAt: '', spot: s })
    // A message for a kind turned off since (a cancel that didn't land) goes nowhere.
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'now' })).toBe('off')
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'soon' })).toBe('sent')
    expect(sent).toHaveLength(1)
  })

  it('reads the choices from a request, treating a missing one as on', () => {
    expect(lib.cleanKinds(undefined)).toEqual({ nightBefore: true, soon: true, now: true })
    expect(lib.cleanKinds({ now: false })).toEqual({ nightBefore: true, soon: true, now: false })
    expect(lib.cleanKinds({ now: 'no' })).toBeNull()
    expect(lib.cleanKinds([true])).toBeNull()
  })

  it('accepts only real push services and real ids', () => {
    expect(lib.validSub(sub)).toBe(true)
    expect(lib.validSub({ ...sub, endpoint: 'https://fcm.googleapis.com/fcm/send/x' })).toBe(true)
    expect(lib.validSub({ ...sub, endpoint: 'https://evil.example/push' })).toBe(false)
    expect(lib.validSub({ ...sub, endpoint: 'http://web.push.apple.com/x' })).toBe(false)
    expect(lib.validId(ID)).toBe(true)
    expect(lib.validId('../../etc')).toBe(false)
  })
})

describe('hosted .ics', () => {
  it('rebuilds the calendar from plain fields and refuses anything else', async () => {
    const { GET } = await import('../api/ics.js')
    const d = {
      u: 'dodger-123',
      d: 'Spot: 6th Ave; check the sign',
      r: [{ k: 'soon', a: '2027-01-08T13:15:00Z', t: 'Sweeper in 45 minutes', b: 'Tap to drive.', u: '' }],
    }
    const ok = await GET(
      new Request(`https://dodger.nyc/api/ics?d=${Buffer.from(JSON.stringify(d)).toString('base64url')}`),
    )
    expect(ok.headers.get('content-type')).toContain('text/calendar')
    const text = await ok.text()
    expect(text).toContain('UID:dodger-123-soon@dodger')
    expect(text).toContain('DTSTART:20270108T131500Z')
    expect(text.replace(/\r\n /g, '')).toContain('6th Ave\\; check the sign')
    const bad = { ...d, r: [{ ...d.r[0], u: 'https://evil.example/' }] }
    const no = await GET(
      new Request(`https://dodger.nyc/api/ics?d=${Buffer.from(JSON.stringify(bad)).toString('base64url')}`),
    )
    expect(no.status).toBe(400)
  })
})
