import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notifyQuestion, notifyReport } from '../api/_lib/notify.js'

const q = { email: 'a@b.co', message: 'Does it cover Ditmas Park?', at: '2026-12-20T15:00:00.000Z' }
const env = { ...process.env }

describe('question alerts', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    process.env = { ...env }
  })

  it('does nothing without keys', async () => {
    delete process.env.RESEND_API_KEY
    delete process.env.NOTION_TOKEN
    await notifyQuestion(q)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('emails hello@ with reply-to the asker and adds a Notion row', async () => {
    process.env.RESEND_API_KEY = 'k'
    process.env.NOTION_TOKEN = 't'
    process.env.NOTION_QUESTIONS_DB = 'db'
    await notifyQuestion(q)
    const calls = fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), body: JSON.parse(init.body) }))
    const mail = calls.find((c) => c.url.includes('resend'))!
    expect(mail.body.to).toEqual(['hello@dodger.nyc'])
    expect(mail.body.reply_to).toBe('a@b.co')
    expect(mail.body.text).toContain('Ditmas Park')
    const row = calls.find((c) => c.url.includes('notion'))!
    expect(row.body.parent.database_id).toBe('db')
    expect(row.body.properties.Email.email).toBe('a@b.co')
  })

  it('never throws when a service fails', async () => {
    process.env.RESEND_API_KEY = 'k'
    process.env.NOTION_TOKEN = 't'
    process.env.NOTION_QUESTIONS_DB = 'db'
    fetchMock.mockImplementation(async () => new Response('nope', { status: 500 }))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(notifyQuestion(q)).resolves.toBeUndefined()
    expect(err).toHaveBeenCalledTimes(2)
  })
})

describe('wrong-sign reports', () => {
  const r = { place: '7th Avenue, east side', faceId: 'f123', reason: 'Wrong sweep time', note: 'Sign says Tue 9-10:30', at: '2026-12-20T15:00:00.000Z' }
  afterEach(() => {
    vi.unstubAllGlobals()
    process.env = { ...env }
  })

  it('adds a Notion row titled as a report, with the block and note, and never throws', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    process.env.NOTION_TOKEN = 't'
    process.env.NOTION_QUESTIONS_DB = 'db'
    delete process.env.RESEND_API_KEY
    await notifyReport(r)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1].body))
    const title = body.properties.Question.title[0].text.content
    expect(title).toBe('Wrong sign: 7th Avenue, east side. Wrong sweep time: Sign says Tue 9-10:30')
    expect(body.children[0].paragraph.rich_text[0].text.content).toContain('f123')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    await expect(notifyReport(r)).resolves.toBeUndefined()
  })
})
