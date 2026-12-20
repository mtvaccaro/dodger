/**
 * Alerts for a question sent from the landing page: an email (Resend) and a row in a Notion database. Each one is
 * optional and runs on its own: a missing key skips it, and a failure is logged without failing the request, since the
 * question is already in Redis.
 *
 * Env: RESEND_API_KEY, QUESTION_ALERT_TO (default hello@dodger.nyc), QUESTION_ALERT_FROM (default questions@dodger.nyc),
 * NOTION_TOKEN, NOTION_QUESTIONS_DB (the database id).
 */

const TIMEOUT_MS = 4000

/** @param {string} url @param {RequestInit} init */
async function post(url, init) {
  const res = await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}: ${(await res.text()).slice(0, 200)}`)
}

/** @param {{ email: string, message: string, at: string }} q */
export function emailQuestion(q) {
  const key = process.env.RESEND_API_KEY
  if (!key) return null
  return post('https://api.resend.com/emails', {
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.QUESTION_ALERT_FROM || 'Dodger <questions@dodger.nyc>',
      to: [process.env.QUESTION_ALERT_TO || 'hello@dodger.nyc'],
      reply_to: q.email,
      subject: `Question from dodger.nyc: ${q.message.replace(/\s+/g, ' ').slice(0, 60)}`,
      text: `${q.message}\n\nFrom: ${q.email}\nSent: ${q.at}\n\nReply to this email to answer.`,
    }),
  })
}

/** @param {{ email: string, message: string, at: string }} q */
export function notionQuestion(q) {
  const token = process.env.NOTION_TOKEN
  const db = process.env.NOTION_QUESTIONS_DB
  if (!token || !db) return null
  return post('https://api.notion.com/v1/pages', {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
    body: JSON.stringify({
      parent: { database_id: db },
      properties: {
        Question: { title: [{ text: { content: q.message.slice(0, 2000) } }] },
        Email: { email: q.email },
        Status: { select: { name: 'New' } },
        Sent: { date: { start: q.at } },
      },
    }),
  })
}

/** Sends both alerts and waits for them, never throwing. @param {{ email: string, message: string, at: string }} q */
export async function notifyQuestion(q) {
  const jobs = [
    ['email', emailQuestion(q)],
    ['notion', notionQuestion(q)],
  ].filter(([, p]) => p)
  const results = await Promise.allSettled(jobs.map(([, p]) => p))
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`question alert (${jobs[i][0]}) failed:`, r.reason?.message ?? r.reason)
  })
}

/**
 * A "This looks wrong" report from the app: a Notion row in the same Site questions database, titled so it reads as a
 * report, and an email when Resend is set up. Never throws. No location beyond the block's name and id.
 * @param {{ place: string, faceId: string, reason: string, note: string, at: string }} r
 */
export async function notifyReport(r) {
  const title = `Wrong sign: ${r.place}. ${r.reason}${r.note ? `: ${r.note}` : ''}`
  const text = `${r.reason}\n\n${r.note || '(no note)'}\n\nBlock: ${r.place}\nBlock id: ${r.faceId}\nSent: ${r.at}`
  const token = process.env.NOTION_TOKEN
  const db = process.env.NOTION_QUESTIONS_DB
  const key = process.env.RESEND_API_KEY
  const jobs = [
    [
      'notion',
      token && db
        ? post('https://api.notion.com/v1/pages', {
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
            body: JSON.stringify({
              parent: { database_id: db },
              properties: {
                Question: { title: [{ text: { content: title.slice(0, 2000) } }] },
                Status: { select: { name: 'New' } },
                Sent: { date: { start: r.at } },
              },
              children: [{ paragraph: { rich_text: [{ text: { content: text.slice(0, 2000) } }] } }],
            }),
          })
        : null,
    ],
    [
      'email',
      key
        ? post('https://api.resend.com/emails', {
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: process.env.QUESTION_ALERT_FROM || 'Dodger <questions@dodger.nyc>',
              to: [process.env.QUESTION_ALERT_TO || 'hello@dodger.nyc'],
              subject: title.slice(0, 90),
              text,
            }),
          })
        : null,
    ],
  ].filter(([, p]) => p)
  const results = await Promise.allSettled(jobs.map(([, p]) => p))
  results.forEach((res, i) => {
    if (res.status === 'rejected') console.error(`report alert (${jobs[i][0]}) failed:`, res.reason?.message ?? res.reason)
  })
}
