import { beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory stand-ins for Upstash Redis, QStash and web-push.
const kv = new Map<string, unknown>()
const zsets = new Map<string, Map<string, number>>()
const zsetOf = (k: string) => zsets.get(k) ?? zsets.set(k, new Map()).get(k)!
/** The reminders waiting for the daily cron. */
const due = () => zsetOf('due')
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
    async zadd(k: string, { score, member }: { score: number; member: string }) {
      zsetOf(k).set(member, score)
    }
    async zrem(k: string, ...m: string[]) {
      m.forEach((x) => zsetOf(k).delete(x))
    }
    async zrange(k: string, min: number, max: number, o?: { withScores?: boolean }) {
      const rows = [...zsetOf(k)].filter(([, s]) => s >= min && s <= max).sort((a, b) => a[1] - b[1])
      return o?.withScores ? rows.flatMap(([m, s]) => [m, s]) : rows.map(([m]) => m)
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
  zsets.clear()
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
    expect(due().size).toBe(4)
    expect(await lib.promoteDue()).toEqual({ promoted: 0, dropped: 0 })
    // Twelve days later the cron hands them over.
    vi.useFakeTimers({ now: Date.now() + 13 * 24 * HOUR, toFake: ['Date'] })
    expect(await lib.promoteDue()).toEqual({ promoted: 4, dropped: 0 })
    vi.useRealTimers()
    expect(due().size).toBe(0)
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

  it('schedules each "no sweeping tomorrow" push on its own and sends it without move buttons', async () => {
    const base = spot(48)
    const skip = (h: number, body: string) => ({
      kind: 'skip' as const,
      at: new Date(Date.now() + h * HOUR).toISOString(),
      title: 'No sweeping tomorrow',
      body,
      path: '/app/',
    })
    // Skips go even with every other reminder turned off but one.
    const s = await lib.schedule(ID, {
      ...base,
      kinds: { nightBefore: false, soon: true, now: false },
      reminders: [...base.reminders, skip(5, 'first'), skip(29, 'second')],
    })
    expect(published.map((p) => p.body.kind)).toEqual(['soon', 'skip-0', 'skip-1', 'cleanup'])
    await lib.putDevice(ID, { sub, platform: 'android', standalone: true, createdAt: '', updatedAt: '', spot: s })
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'skip-1' })).toBe('sent')
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'skip-1' })).toBe('duplicate')
    expect(sent[0].payload).toMatchObject({ title: 'No sweeping tomorrow', body: 'second', kind: 'skip', actions: false })
    expect(sent[0].payload.tag).toBe('skip-car1')
    expect(await lib.snooze(ID, s.version, 'skip')).toBe(false)
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'skip-2' })).toBe('stale')
    // The spot changes: the skips are cancelled with the rest, and a stray one goes nowhere.
    await lib.unschedule(s)
    expect(cancelled).toEqual(s.queued)
    await park(72)
    expect(await lib.deliver({ id: ID, version: s.version, kind: 'skip-0' })).toBe('stale')
    expect(sent).toHaveLength(1)
  })

  it('holds a skip more than a week out for the daily cron', async () => {
    const base = spot(19 * 24)
    const at = new Date(Date.now() + 10 * 24 * HOUR).toISOString()
    await lib.schedule(ID, { ...base, reminders: [{ kind: 'skip', at, title: 't', body: 'b', path: '/app/' }] })
    expect(published).toHaveLength(0)
    expect([...due().keys()].some((m) => m.endsWith('|skip-0'))).toBe(true)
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

describe('rate limits', () => {
  beforeEach(() => {
    for (const k of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'QSTASH_TOKEN', 'QSTASH_CURRENT_SIGNING_KEY', 'QSTASH_NEXT_SIGNING_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'])
      vi.stubEnv(k, 'x')
    return () => vi.unstubAllEnvs()
  })
  const post = (path: string, body: unknown, ip = '203.0.113.7', method = 'POST') =>
    new Request(`https://dodger.nyc${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-real-ip': ip },
      body: JSON.stringify(body),
    })

  it('caps calls per IP per hour and keeps no address', async () => {
    for (let i = 0; i < lib.LIMITS.ipHour; i++) expect(await lib.ipLimit(post('/x', {}))).toBeNull()
    expect((await lib.ipLimit(post('/x', {})))?.status).toBe(429)
    // Another IP is unaffected.
    expect(await lib.ipLimit(post('/x', {}, '198.51.100.9'))).toBeNull()
    expect([...kv.keys()].some((k) => k.includes('203.0.113.7'))).toBe(false)
  })

  it('caps spot changes per device, counting only real changes', async () => {
    const { PUT } = await import('../api/push/spot.js')
    await lib.putDevice(ID, { sub, platform: 'ios', standalone: true, createdAt: '', updatedAt: '' })
    // Built once each: spot() reads the clock, so rebuilding "the same spot" a millisecond later would be a new one.
    const bodies = new Map<number, unknown>()
    const body = (n: number) => {
      if (!bodies.has(n)) {
        const s = spot(2 + n)
        bodies.set(n, { deviceId: ID, spot: { carId: 'car1', faceId: '12R', label: s.label, deadline: s.deadline, reminders: s.reminders } })
      }
      return bodies.get(n)
    }
    for (let i = 0; i < lib.LIMITS.spotsPerDevice; i++) expect((await PUT(post('/api/push/spot', body(i), `10.0.0.${i}`, 'PUT'))).status).toBe(200)
    // The same spot again is unchanged and not counted.
    expect((await PUT(post('/api/push/spot', body(lib.LIMITS.spotsPerDevice - 1), '10.1.0.1', 'PUT'))).status).toBe(200)
    expect((await PUT(post('/api/push/spot', body(999), '10.1.0.2', 'PUT'))).status).toBe(429)
  })

  it('takes up to three skips with a spot and refuses more, or a repeated reminder', async () => {
    const { PUT } = await import('../api/push/spot.js')
    await lib.putDevice(ID, { sub, platform: 'ios', standalone: true, createdAt: '', updatedAt: '' })
    const s = spot(200)
    const skip = { kind: 'skip', at: new Date(Date.now() + 30 * HOUR).toISOString(), title: 'No sweeping tomorrow', body: 'b', path: '/app/' }
    const body = (reminders: unknown[]) => ({
      deviceId: ID,
      spot: { carId: 'car1', faceId: '12R', label: s.label, deadline: s.deadline, reminders },
    })
    const ok = await PUT(post('/api/push/spot', body([...s.reminders, skip, skip, skip]), '10.2.0.1', 'PUT'))
    expect(ok.status).toBe(200)
    expect((await ok.json()).scheduled).toHaveLength(6)
    expect((await lib.getDevice(ID))!.spot!.reminders.filter((r) => r.kind === 'skip')).toHaveLength(3)
    expect((await PUT(post('/api/push/spot', body([...s.reminders, skip, skip, skip, skip]), '10.2.0.2', 'PUT'))).status).toBe(400)
    expect((await PUT(post('/api/push/spot', body([s.reminders[0], s.reminders[0]]), '10.2.0.3', 'PUT'))).status).toBe(400)
  })

  it('stores the spot’s borough, refuses an unknown one, and keeps older spots’ versions', async () => {
    const { PUT } = await import('../api/push/spot.js')
    await lib.putDevice(ID, { sub, platform: 'ios', standalone: true, createdAt: '', updatedAt: '' })
    const s = spot(30)
    const body = (extra: object) => ({
      deviceId: ID,
      spot: { carId: 'car1', faceId: '12R', label: s.label, deadline: s.deadline, reminders: s.reminders, sweep: true, ...extra },
    })
    const plain = await (await PUT(post('/api/push/spot', body({}), '10.3.0.1', 'PUT'))).json()
    expect((await lib.getDevice(ID))!.spot!.borough).toBeUndefined()
    // Indexed by its sweep deadline, for the 311 poll.
    expect(zsetOf(lib.SWEEPS).get(ID)).toBe(Date.parse(s.deadline))
    const queens = await (await PUT(post('/api/push/spot', body({ borough: 'queens' }), '10.3.0.2', 'PUT'))).json()
    expect(queens.version).not.toBe(plain.version)
    expect((await lib.getDevice(ID))!.spot!.borough).toBe('queens')
    expect((await PUT(post('/api/push/spot', body({ borough: 'jersey' }), '10.3.0.3', 'PUT'))).status).toBe(400)
    // No borough hashes as before boroughs existed, so a spot already saved isn't rescheduled.
    const again = await (await PUT(post('/api/push/spot', body({}), '10.3.0.4', 'PUT'))).json()
    expect(again.version).toBe(plain.version)
    const { DELETE } = await import('../api/push/spot.js')
    await DELETE(post('/api/push/spot', { deviceId: ID }, '10.3.0.5', 'DELETE'))
    expect(zsetOf(lib.SWEEPS).has(ID)).toBe(false)
  })

  it('caps new devices per day across everyone, but lets known devices refresh', async () => {
    const { POST } = await import('../api/push/subscribe.js')
    kv.set(`rl:newdev:all:${Math.floor(Date.now() / 1000 / 86_400)}`, lib.LIMITS.newDevicesPerDay)
    const other = '0b6f8d2e-1c3a-4e5b-9f7d-8a2c4e6b1d3f'
    expect((await POST(post('/api/push/subscribe', { deviceId: other, subscription: sub }))).status).toBe(429)
    await lib.putDevice(ID, { sub, platform: 'ios', standalone: true, createdAt: '', updatedAt: '' })
    expect((await POST(post('/api/push/subscribe', { deviceId: ID, subscription: sub }))).status).toBe(200)
  })

  it('lets real users through when Redis fails', async () => {
    const r = lib.redis()
    const incr = r.incr
    r.incr = async () => {
      throw new Error('down')
    }
    expect(await lib.rateLimit('x', 'y', 1, 60)).toBeNull()
    r.incr = incr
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

describe('best time to move push (DODGER-259)', () => {
  it('goes with the night-before choice', () => {
    expect(lib.wants({ kinds: { nightBefore: false, soon: true, now: true } }, 'best')).toBe(false)
    expect(lib.wants({ kinds: { nightBefore: true, soon: true, now: true } }, 'best')).toBe(true)
    expect(lib.wants({}, 'trip')).toBe(true)
  })
})
