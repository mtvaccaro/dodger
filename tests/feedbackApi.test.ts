import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory stand-in for Upstash Redis; Notion is a stubbed fetch.
const kv = new Map<string, number>()
const lists = new Map<string, string[]>()
vi.mock('@upstash/redis', () => ({
  Redis: class {
    async incr(k: string) {
      const n = (kv.get(k) ?? 0) + 1
      kv.set(k, n)
      return n
    }
    async expire() {}
    async rpush(k: string, v: string) {
      lists.set(k, [...(lists.get(k) ?? []), v])
    }
  },
}))

const { POST, summary } = await import('../api/feedback.js')

const env = { ...process.env }
let ip = 0
const req = (body: object, from = `10.0.0.${++ip}`) =>
  new Request('https://dodger.nyc/api/feedback', {
    method: 'POST',
    headers: { 'x-real-ip': from },
    body: JSON.stringify(body),
  })
const JPEG = 'data:image/jpeg;base64,' + Buffer.from('fake jpeg').toString('base64')
const good = {
  message: 'The map froze after I saved my spot',
  screen: 'Settings',
  build: 'abc1234 2026-12-20T15:00Z',
  device: 'iPhone, iOS 18.2 · 390×844 @3x · Home Screen app',
  block: '6th Avenue, 3rd Street → 4th Street',
}

describe('feedback endpoint', () => {
  let calls: { url: string; init: RequestInit }[]
  beforeEach(() => {
    kv.clear()
    lists.clear()
    calls = []
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test'
    process.env.UPSTASH_REDIS_REST_TOKEN = 'r'
    process.env.NOTION_TOKEN = 't'
    delete process.env.NOTION_FEEDBACK_DB
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init })
        if (url.endsWith('/file_uploads')) return Response.json({ id: 'up1' })
        return Response.json({})
      }),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    process.env = { ...env }
  })

  it('answers 503 without Redis, and 400 without a message', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL
    expect((await POST(req(good))).status).toBe(503)
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test'
    expect((await POST(req({ ...good, message: '   ' }))).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('keeps it in Redis and adds an In-app row to the Feedback database', async () => {
    expect((await POST(req(good))).status).toBe(200)
    const kept = JSON.parse(lists.get('feedback')![0]!)
    expect(kept).toMatchObject({ message: good.message, screen: 'Settings', screenshot: false })
    expect(calls.map((c) => c.url)).toEqual(['https://api.notion.com/v1/pages'])
    const row = JSON.parse(String(calls[0]!.init.body))
    expect(row.parent.database_id).toBe('43c6a7ec-cf21-81a3-8188-cbc716ca1709')
    expect(row.properties.Summary.title[0].text.content).toBe(good.message)
    expect(row.properties.Channel.select.name).toBe('In-app')
    expect(row.properties.Status.status.name).toBe('New')
    expect(row.properties.Build.rich_text[0].text.content).toBe(good.build)
    expect(row.properties.Device.rich_text[0].text.content).toBe(good.device)
    expect(row.properties['Block or location'].rich_text[0].text.content).toBe(good.block)
    expect(row.properties.Screenshot).toBeUndefined()
  })

  it('drops fields it does not know, such as coordinates', async () => {
    await POST(req({ ...good, lat: 40.67, lng: -73.98 }))
    expect(lists.get('feedback')![0]).not.toContain('40.67')
    expect(String(calls[0]!.init.body)).not.toContain('40.67')
  })

  it('uploads the screenshot and attaches it to the row', async () => {
    expect((await POST(req({ ...good, image: JPEG }))).status).toBe(200)
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.notion.com/v1/file_uploads',
      'https://api.notion.com/v1/file_uploads/up1/send',
      'https://api.notion.com/v1/pages',
    ])
    const row = JSON.parse(String(calls[2]!.init.body))
    expect(row.properties.Screenshot.files[0].file_upload.id).toBe('up1')
    expect(JSON.parse(lists.get('feedback')![0]!).screenshot).toBe(true)
  })

  it('still answers ok when Notion fails, since Redis has it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 500 })))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(req({ ...good, image: JPEG }))).status).toBe(200)
    expect(lists.get('feedback')).toHaveLength(1)
    expect(err).toHaveBeenCalled()
    err.mockRestore()
  })

  it('skips Notion without a token', async () => {
    delete process.env.NOTION_TOKEN
    expect((await POST(req(good))).status).toBe(200)
    expect(calls).toHaveLength(0)
  })

  it('limits each IP to 5 an hour', async () => {
    for (let i = 0; i < 5; i++) expect((await POST(req(good, '1.2.3.4'))).status).toBe(200)
    expect((await POST(req(good, '1.2.3.4'))).status).toBe(429)
    expect((await POST(req(good, '5.6.7.8'))).status).toBe(200)
  })

  it('titles the row with the first line, cut at a word', () => {
    expect(summary('Short one\nmore detail')).toBe('Short one')
    const long = 'The reminder came an hour late on Tuesday and I nearly got a ticket on the north side of the block'
    expect(summary(long).length).toBeLessThanOrEqual(81)
    expect(summary(long).endsWith('…')).toBe(true)
  })
})
