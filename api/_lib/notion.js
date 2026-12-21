/**
 * Small Notion API helpers shared by the Note tool (api/notes.js) and in-app feedback (api/feedback.js). The token,
 * NOTION_TOKEN, stays on the server; its integration must be connected to each page or database it writes to.
 */
const NOTION = 'https://api.notion.com/v1'

export const notionHeaders = (extra = {}) => ({
  Authorization: `Bearer ${process.env.NOTION_TOKEN}`,
  'Notion-Version': '2022-06-28',
  ...extra,
})

/** @param {string} path @param {RequestInit} init */
export async function notion(path, init) {
  const res = await fetch(`${NOTION}${path}`, { ...init, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`notion ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return res.json()
}

/** Uploads a JPEG or PNG data URL to Notion and returns the file upload id, or null if it isn't one. */
export async function uploadImage(dataUrl, name = 'screen') {
  const m = /^data:image\/(jpeg|png);base64,(.+)$/.exec(dataUrl)
  if (!m) return null
  const type = `image/${m[1]}`
  const filename = `${name}-${Date.now()}.${m[1] === 'png' ? 'png' : 'jpg'}`
  const up = await notion('/file_uploads', {
    method: 'POST',
    headers: notionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ mode: 'single_part', filename, content_type: type }),
  })
  const form = new FormData()
  form.append('file', new Blob([Buffer.from(m[2], 'base64')], { type }), filename)
  await notion(`/file_uploads/${up.id}/send`, { method: 'POST', headers: notionHeaders(), body: form })
  return up.id
}
