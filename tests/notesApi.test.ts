import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '../api/notes.js'

const env = { ...process.env }
const req = (body: object) => new Request('https://dodger.nyc/api/notes', { method: 'POST', body: JSON.stringify(body) })
const PNG = 'data:image/jpeg;base64,' + Buffer.from('fake jpeg').toString('base64')

describe('Note tool endpoint', () => {
  let calls: { url: string; init: RequestInit }[]
  beforeEach(() => {
    calls = []
    process.env.NOTES_KEY = 'open-sesame'
    process.env.NOTION_TOKEN = 't'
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

  it('answers 503 until NOTES_KEY is set, and 401 for a wrong key', async () => {
    delete process.env.NOTES_KEY
    expect((await POST(req({ key: 'x', text: 'hi' }))).status).toBe(503)
    process.env.NOTES_KEY = 'open-sesame'
    expect((await POST(req({ key: 'nope', text: 'hi' }))).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('checks a key and that Notion can see the page, without writing anything', async () => {
    expect((await POST(req({ key: 'open-sesame', check: true }))).status).toBe(200)
    expect(calls.map((c) => c.init.method ?? 'GET')).toEqual(['GET'])
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not shared', { status: 404 })))
    expect((await POST(req({ key: 'open-sesame', check: true }))).status).toBe(424)
  })

  it('uploads the picture and appends an unchecked to-do with it and the context', async () => {
    const res = await POST(req({ key: 'open-sesame', text: 'Flag link floats', images: [PNG], context: ['Screen: Home', 'URL: /app/'] }))
    expect(res.status).toBe(200)
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.notion.com/v1/file_uploads',
      'https://api.notion.com/v1/file_uploads/up1/send',
      'https://api.notion.com/v1/blocks/43c6a7ec-cf21-81b9-b4f5-fd530602bd9a/children',
    ])
    const todo = JSON.parse(String(calls[2]!.init.body)).children[0]
    expect(todo.to_do.checked).toBe(false)
    expect(todo.to_do.rich_text[0].text.content).toBe('Flag link floats')
    expect(todo.to_do.children[0].image.file_upload.id).toBe('up1')
    expect(todo.to_do.children[1].paragraph.rich_text[0].text.content).toBe('Screen: Home\nURL: /app/')
  })

  it('still saves the text when the picture upload fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init })
        if (url.includes('file_uploads')) return new Response('no', { status: 500 })
        return Response.json({})
      }),
    )
    const res = await POST(req({ key: 'open-sesame', text: 'x', images: [PNG] }))
    expect(await res.json()).toEqual({ ok: true, imageFailed: true })
    expect(calls.at(-1)!.url).toContain('/children')
  })
})
