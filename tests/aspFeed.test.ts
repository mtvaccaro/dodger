import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory stand-ins for Upstash Redis, QStash, web-push and 311.
const kv = new Map<string, unknown>()
const zsets = new Map<string, Map<string, number>>()
/** Device records read (ids) and SCAN calls, to check the poll reads only the devices it needs. */
const reads: string[] = []
const scans = { n: 0 }
const zsetOf = (k: string) => zsets.get(k) ?? zsets.set(k, new Map()).get(k)!
const published: { url: string; body: { slot: number }; notBefore: number; deduplicationId: string }[] = []
const cancelled: string[] = []
const sent: { endpoint: string; payload: Record<string, unknown> }[] = []

vi.mock('@upstash/redis', () => ({
  Redis: class {
    async get(k: string) {
      if (k.startsWith('dev:')) reads.push(k.slice(4))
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
    async zadd(k: string, { score, member }: { score: number; member: string }) {
      zsetOf(k).set(member, score)
    }
    async zrem(k: string, ...m: string[]) {
      m.forEach((x) => zsetOf(k).delete(x))
    }
    async zrange(k: string, min: number, max: number) {
      return [...zsetOf(k)]
        .filter(([, s]) => s >= min && s <= max)
        .sort((a, b) => a[1] - b[1])
        .map(([m]) => m)
    }
    async zremrangebyscore(k: string, min: number, max: number) {
      for (const [m, s] of zsetOf(k)) if (s >= min && s <= max) zsetOf(k).delete(m)
    }
    async scan(cursor: string, { match }: { match: string }) {
      scans.n++
      const prefix = match.replace('*', '')
      return ['0', cursor === '0' ? [...kv.keys()].filter((k) => k.startsWith(prefix)) : []]
    }
  },
}))
vi.mock('@upstash/qstash', () => ({
  Client: class {
    messages = { cancel: async (ids: string[]) => void cancelled.push(...ids) }
    async publishJSON(o: (typeof published)[0]) {
      published.push(o)
      return { messageId: `msg${published.length}` }
    }
  },
  Receiver: class {},
}))
vi.mock('web-push', () => ({
  setVapidDetails() {},
  async sendNotification(sub: { endpoint: string }, payload: string) {
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) })
  },
}))

const asp = await import('../api/_lib/asp.js')
const push = await import('../api/_lib/push.js')

/** 311's answer for a day, as portal.311.nyc.gov/home-cal sends it: JSON after a run of blank lines. */
function day311(date: string, detail?: { status: string; name: string; message: string }) {
  const [y, m, d] = date.split('-')
  return `\n\n\n  {\n  "totalcount": "3",\n  "date" : "${m}/${d}/${y}",\n  "results": [${JSON.stringify({
    CalendarName: 'Alternate Side Parking',
    WeekDayRecordName: 'IN EFFECT',
    CalendarDetailName: detail?.name ?? '',
    CalendarDetailMessage: detail?.message ?? '',
    CalendarDetailStatus: detail?.status ?? '',
  })}, {"CalendarName": "Collections"}]\n}\n`
}

const SNOW = {
  status: 'SUSPENDED',
  name: 'Snow 1/26 - 1/31/2026',
  message: 'Alternate side parking is suspended due to snow. Meters are in effect.',
}

describe('reading 311', () => {
  it('finds a snow suspension', () => {
    expect(asp.parseDay(day311('2026-01-26', SNOW), '2026-01-26')).toMatchObject({ suspended: true, reason: 'snow' })
  })

  it('names a holiday without its year', () => {
    const xmas = {
      status: 'SUSPENDED',
      name: 'Christmas Day 2026',
      message: 'Alternate side parking and meters are suspended for Christmas Day.',
    }
    expect(asp.parseDay(day311('2026-12-25', xmas), '2026-12-25')).toMatchObject({
      suspended: true,
      reason: 'Christmas Day',
    })
    const july = {
      status: 'SUSPENDED',
      name: 'Independence Day (Observed) 2026',
      message: 'Alternate side parking and meters are suspended for Independence Day (Observed).',
    }
    expect(asp.parseDay(day311('2026-07-03', july), '2026-07-03').reason).toBe('Independence Day (Observed)')
  })

  it('says "Suspended" for an emergency with no reason worth showing', () => {
    const e = {
      status: 'SUSPENDED',
      name: 'Emergency 3/9',
      message: 'Alternate side parking is suspended due to a declared emergency.',
    }
    expect(asp.parseDay(day311('2026-03-09', e), '2026-03-09')).toMatchObject({ suspended: true, reason: 'Suspended' })
  })

  it('keeps the boroughs a suspension covers: the ones named, all but the excepted, or all five', () => {
    const msg = (message: string) =>
      asp.parseDay(day311('2026-12-22', { status: 'SUSPENDED', name: 'Snow', message }), '2026-12-22')
    expect(msg('Alternate side parking is suspended in Queens.')).toMatchObject({ suspended: true, boroughs: ['queens'] })
    expect(msg('Suspended in Staten Island and the Bronx due to snow.').boroughs).toEqual(['bronx', 'staten-island'])
    expect(msg('Alternate side parking is suspended in all boroughs except Manhattan.').boroughs).toEqual([
      'bronx',
      'brooklyn',
      'queens',
      'staten-island',
    ])
    expect(msg('Alternate side parking is suspended citywide, including Brooklyn.').boroughs).toHaveLength(5)
    expect(msg('Alternate side parking is suspended due to snow.').boroughs).toHaveLength(5)
  })

  it('treats a normal day and a meters-only suspension as in effect everywhere', () => {
    expect(asp.parseDay(day311('2026-12-22'), '2026-12-22').suspended).toBe(false)
    const meters = {
      status: 'SUSPENDED',
      name: 'Meters',
      message: 'Meters are suspended. Alternate side parking remains in effect.',
    }
    expect(asp.parseDay(day311('2026-12-22', meters), '2026-12-22').suspended).toBe(false)
    const queens = {
      status: 'SUSPENDED',
      name: 'Water main',
      message: 'Alternate side parking is in effect in Queens. Meters are suspended.',
    }
    expect(asp.parseDay(day311('2026-12-22', queens), '2026-12-22')).toMatchObject({ suspended: false, boroughs: [] })
  })

  it('refuses an answer for the wrong day or one that isn’t JSON', () => {
    expect(() => asp.parseDay(day311('2026-12-23'), '2026-12-22')).toThrow(/wrong date/)
    expect(() => asp.parseDay('<html>maintenance</html>', '2026-12-22')).toThrow()
  })
})

describe('polling', () => {
  const ID = '6f1c2b0e-8a8e-4c1f-9a3e-2b9f4f1d7c11'
  const ID2 = '7a1c2b0e-8a8e-4c1f-9a3e-2b9f4f1d7c12'
  const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'p', auth: 'a' } }
  // Sunday Jan 25 2026, 4 PM New York: Monday's sweep gets called off for snow.
  const NOW = Date.parse('2026-01-25T21:00:00Z')
  const MONDAY_9AM = '2026-01-26T14:00:00.000Z'
  let answers: Record<string, string | null>

  const spot = (deadline: string, sweep = true) => ({
    version: 'v1',
    carId: 'car1',
    faceId: '12R',
    label: '6th Avenue, 3rd Street → 4th Street, west side',
    deadline,
    reminders: [{ kind: 'soon' as const, at: '2026-01-26T13:15:00.000Z', title: 't', body: 'b', path: '/app/' }],
    sweep,
    queued: ['q1', 'q2'],
    waiting: [],
  })
  const device = (s: ReturnType<typeof spot> & { borough?: string }) => ({
    sub,
    platform: 'ios',
    standalone: true,
    createdAt: '',
    updatedAt: '',
    spot: s,
  })

  beforeEach(() => {
    kv.clear()
    zsets.clear()
    reads.length = 0
    scans.n = 0
    published.length = 0
    cancelled.length = 0
    sent.length = 0
    answers = {
      '2026-01-25': day311('2026-01-25'),
      '2026-01-26': day311('2026-01-26', SNOW),
      '2026-01-27': day311('2026-01-27', SNOW),
    }
    vi.stubGlobal('fetch', async (url: string) => {
      const [m, d, y] = new URL(url).searchParams.get('today')!.split('/')
      const text = answers[`${y}-${m}-${d}`]
      return text == null ? new Response('down', { status: 502 }) : new Response(text, { status: 200 })
    })
    process.env.VAPID_PUBLIC_KEY =
      'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM'
    process.env.VAPID_PRIVATE_KEY = 'x'
  })
  afterEach(() => vi.unstubAllGlobals())

  it('stores the next three days and tells the device whose sweep was called off, once', async () => {
    await push.putDevice(ID, device(spot(MONDAY_9AM)))
    await push.putDevice(ID2, device(spot('2026-01-28T14:00:00.000Z'))) // Wednesday: unaffected
    const r = await asp.pollAsp(NOW)
    expect(r).toMatchObject({ suspended: ['2026-01-26', '2026-01-27'], told: 1, errors: [] })
    expect(sent).toHaveLength(1)
    expect(sent[0].payload).toMatchObject({
      title: 'No sweeping tomorrow',
      body: 'Alternate side parking is suspended for snow. Your car on 6th Avenue can stay. Tap to see your new move time.',
      url: '/app/',
      kind: 'skip',
    })
    // Its queued move reminders are cancelled and anything that slips through is stale.
    expect(cancelled).toEqual(['q1', 'q2'])
    const d = await push.getDevice(ID)
    expect(d!.spot).toMatchObject({ calledOff: '2026-01-26', version: 'v1-off', queued: [] })
    expect(await push.deliver({ id: ID, version: 'v1', kind: 'soon' })).toBe('stale')
    // The next poll says nothing new.
    await asp.pollAsp(NOW + 30 * 60_000)
    expect(sent).toHaveLength(1)
  })

  it('holds a push found overnight until 6:30 AM, worded for the day it arrives', async () => {
    await push.putDevice(ID, device(spot(MONDAY_9AM)))
    // Sunday 11:30 PM: Monday's sweep is called off.
    vi.useFakeTimers({ now: Date.parse('2026-01-26T04:30:00Z'), toFake: ['Date'] })
    const r = await asp.pollAsp(Date.now())
    vi.useRealTimers()
    expect(r.told).toBe(1)
    expect(sent).toHaveLength(0)
    const held = published.find((p) => (p.body as unknown as { kind: string }).kind === 'skip-0')!
    expect(held.notBefore).toBe(Date.parse('2026-01-26T11:30:00Z') / 1000)
    const d = await push.getDevice(ID)
    expect(d!.spot!.reminders[0]).toMatchObject({ kind: 'skip', title: 'No sweeping today' })
    vi.useFakeTimers({ now: Date.parse('2026-01-26T11:30:00Z'), toFake: ['Date'] })
    expect(await push.deliver({ id: ID, version: d!.spot!.version, kind: 'skip-0' })).toBe('sent')
    vi.useRealTimers()
    expect(sent[0].payload).toMatchObject({ title: 'No sweeping today', kind: 'skip', url: '/app/' })
  })

  it('sends overnight anyway when the sweep starts before 6:30 AM', async () => {
    await push.putDevice(ID, device(spot('2026-01-26T11:00:00.000Z'))) // Monday 6:00 AM
    await asp.pollAsp(Date.parse('2026-01-26T10:00:00Z')) // 5:00 AM
    expect(sent).toHaveLength(1)
    expect(sent[0].payload.title).toBe('No sweeping today')
  })

  it('finds 6:30 AM in winter and summer', () => {
    expect(new Date(asp.afterQuiet(Date.parse('2026-01-26T04:30:00Z'))).toISOString()).toBe('2026-01-26T11:30:00.000Z')
    expect(new Date(asp.afterQuiet(Date.parse('2026-07-14T02:30:00Z'))).toISOString()).toBe('2026-07-14T10:30:00.000Z')
    const noon = Date.parse('2026-07-14T16:00:00Z')
    expect(asp.afterQuiet(noon)).toBe(noon)
  })

  it('leaves alone a deadline that isn’t a sweep, or one from an app too old to say', async () => {
    await push.putDevice(ID, device(spot(MONDAY_9AM, false)))
    expect((await asp.pollAsp(NOW)).told).toBe(0)
    expect(sent).toHaveLength(0)
  })

  it('keeps what it knew about a day 311 doesn’t answer', async () => {
    await asp.pollAsp(NOW)
    answers['2026-01-26'] = null
    const r = await asp.pollAsp(NOW + 30 * 60_000)
    expect(r.suspended).toContain('2026-01-26')
    expect(r.errors[0]).toMatch(/2026-01-26/)
  })

  it('polls every half hour from 5 AM, and a slot runs once', async () => {
    // 4:10 PM → 4:30 PM; 11:50 PM → 5:00 AM the next morning (EST, UTC−5).
    expect(new Date(asp.nextSlot(Date.parse('2026-01-25T21:10:00Z'))).toISOString()).toBe('2026-01-25T21:30:00.000Z')
    expect(new Date(asp.nextSlot(Date.parse('2026-01-26T04:50:00Z'))).toISOString()).toBe('2026-01-26T10:00:00.000Z')
    const slot = await asp.scheduleNext(Date.parse('2026-01-25T21:10:00Z'))
    expect(published[0]).toMatchObject({ body: { slot }, notBefore: slot / 1000, deduplicationId: `asp-${slot}` })
    expect(published[0].url).toMatch(/\/api\/asp\/poll$/)
    expect(await asp.claimSlot(slot)).toBe(true)
    expect(await asp.claimSlot(slot)).toBe(false)
  })

  const QUEENS_SNOW = { ...SNOW, message: 'Alternate side parking is suspended in Queens due to snow.' }

  it('tells only the phones parked in the borough 311 suspended', async () => {
    answers['2026-01-26'] = day311('2026-01-26', QUEENS_SNOW)
    answers['2026-01-27'] = day311('2026-01-27')
    await push.putDevice(ID, device(spot(MONDAY_9AM))) // no borough: Brooklyn
    await push.putDevice(ID2, device({ ...spot(MONDAY_9AM), borough: 'queens' }))
    const r = await asp.pollAsp(NOW)
    expect(r).toMatchObject({ suspended: ['2026-01-26'], told: 1 })
    expect(sent).toHaveLength(1)
    expect((await push.getDevice(ID2))!.spot).toMatchObject({ calledOff: '2026-01-26' })
    expect((await push.getDevice(ID))!.spot!.calledOff).toBeUndefined()
    expect(cancelled).toEqual(['q1', 'q2'])
  })

  it('reads only the devices sweeping on a suspended day, through the index', async () => {
    await push.putDevice(ID, device(spot(MONDAY_9AM)))
    await push.putDevice(ID2, device(spot('2026-01-28T14:00:00.000Z'))) // Wednesday: not suspended
    await asp.pollAsp(NOW) // first poll: adds older records to the index once
    reads.length = 0
    scans.n = 0
    answers['2026-01-27'] = day311('2026-01-27', SNOW)
    await asp.pollAsp(NOW + 30 * 60_000)
    expect(scans.n).toBe(0)
    expect(reads).not.toContain(ID2)
  })

  it('keeps the index in step as a spot is saved, called off, moved and cleared', async () => {
    const index = () => [...zsetOf(push.SWEEPS).keys()]
    await push.putDevice(ID, device(spot(MONDAY_9AM)))
    await push.putDevice(ID2, device(spot(MONDAY_9AM, false))) // not a sweep: never indexed
    expect(index()).toEqual([ID])
    await asp.pollAsp(NOW) // called off: nothing left to call off
    expect(index()).toEqual([])
    await push.putDevice(ID, device({ ...spot('2026-01-28T14:00:00.000Z'), version: 'v2' })) // parked again
    expect(zsetOf(push.SWEEPS).get(ID)).toBe(Date.parse('2026-01-28T14:00:00.000Z'))
    const { spot: _, ...moved } = (await push.getDevice(ID))!
    await push.putDevice(ID, moved) // moved the car
    expect(index()).toEqual([])
    await push.putDevice(ID, device(spot(MONDAY_9AM)))
    await push.deleteDevice(ID)
    expect(index()).toEqual([])
    // The deadline's cleanup forgets the spot, and with it the index entry.
    await push.putDevice(ID2, device(spot(MONDAY_9AM)))
    vi.useFakeTimers({ now: Date.parse(MONDAY_9AM) + 2 * 60_000, toFake: ['Date'] })
    expect(await push.deliver({ id: ID2, version: 'v1', kind: 'cleanup' })).toBe('sent')
    vi.useRealTimers()
    expect(index()).toEqual([])
  })

  it('finds devices saved before the index, once', async () => {
    // Written straight to Redis, as the server did before the index existed.
    kv.set(`dev:${ID}`, device(spot(MONDAY_9AM)))
    expect((await asp.pollAsp(NOW)).told).toBe(1)
    expect(scans.n).toBe(1)
    await asp.pollAsp(NOW + 30 * 60_000)
    expect(scans.n).toBe(1)
  })

  it('drops an index entry whose device record expired', async () => {
    await push.putDevice(ID, device(spot(MONDAY_9AM)))
    kv.delete(`dev:${ID}`)
    await asp.pollAsp(NOW)
    expect(zsetOf(push.SWEEPS).has(ID)).toBe(false)
  })

  it('serves only the suspended days to the app, per borough', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test'
    answers['2026-01-27'] = day311('2026-01-27', QUEENS_SNOW)
    await asp.pollAsp(NOW)
    const { GET } = await import('../api/asp/index.js')
    const get = async (q = '') => (await GET(new Request(`https://dodger.nyc/api/asp${q}`))).json()
    const both = [
      { date: '2026-01-26', reason: 'snow' },
      { date: '2026-01-27', reason: 'snow' },
    ]
    // Older apps send no borough: Brooklyn.
    expect((await get()).suspended).toEqual([both[0]])
    expect(await get('?borough=brooklyn')).toMatchObject({ borough: 'brooklyn', suspended: [both[0]] })
    expect((await get('?borough=queens')).suspended).toEqual(both)
    expect((await GET(new Request('https://dodger.nyc/api/asp?borough=jersey'))).status).toBe(400)
  })

  it('reads a status stored before boroughs as Brooklyn’s', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test'
    const day = { date: '2026-01-26', suspended: true, reason: 'snow', name: '', message: '' }
    kv.set('asp:status', { checkedAt: new Date(NOW).toISOString(), days: { '2026-01-26': day } })
    const { GET } = await import('../api/asp/index.js')
    const get = async (q: string) => (await GET(new Request(`https://dodger.nyc/api/asp${q}`))).json()
    expect((await get('?borough=brooklyn')).suspended).toHaveLength(1)
    expect((await get('?borough=queens')).suspended).toHaveLength(0)
  })
})
