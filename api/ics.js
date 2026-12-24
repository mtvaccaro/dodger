/**
 * Serve move reminders as a real .ics file. An iPhone Home Screen web app can't hand a downloaded blob to
 * Calendar, so there the app opens this URL instead, and iOS shows its "Add to Calendar" sheet.
 *
 * The reminders ride in the query string (base64url JSON) and are rebuilt here from plain fields, so this can only
 * ever serve a Dodger reminder calendar. Mirrors src/engine/ics.ts.
 */

const stamp = (d) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
const escape = (s) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
const utf8 = new TextEncoder()
function fold(line) {
  const out = []
  let current = ''
  let bytes = 0
  for (const ch of line) {
    const n = utf8.encode(ch).length
    if (bytes + n > 75) {
      out.push(current)
      current = ' '
      bytes = 1
    }
    current += ch
    bytes += n
  }
  out.push(current)
  return out.join('\r\n')
}

const KINDS = new Set(['nightBefore', 'soon', 'now', 'trip', 'best'])
const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null)

/** @param {Request} req */
export function GET(req) {
  const url = new URL(req.url)
  const raw = url.searchParams.get('d') ?? ''
  let data
  try {
    if (raw.length > 4000) throw new Error('too long')
    data = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
  } catch {
    return new Response('Bad calendar link', { status: 400 })
  }
  const uid = str(data.u, 40)
  const details = str(data.d ?? '', 300)
  const reminders = Array.isArray(data.r) ? data.r.slice(0, 5) : []
  if (!uid || !/^[\w-]+$/.test(uid) || details == null || !reminders.length)
    return new Response('Bad calendar link', { status: 400 })

  const now = new Date()
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Dodger//Parking reminders//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ]
  for (const r of reminders) {
    const at = new Date(r.a)
    const title = str(r.t, 90)
    const body = str(r.b, 240)
    const link = str(r.u ?? '', 200)
    if (!KINDS.has(r.k) || !title || !body || link == null || !Number.isFinite(at.getTime()))
      return new Response('Bad calendar link', { status: 400 })
    if (link && !link.startsWith(url.origin + '/app/')) return new Response('Bad calendar link', { status: 400 })
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}-${r.k}@dodger`,
      `DTSTAMP:${stamp(now)}`,
      `SEQUENCE:${Math.floor(now.getTime() / 1000)}`,
      `DTSTART:${stamp(at)}`,
      `DTEND:${stamp(new Date(at.getTime() + 10 * 60_000))}`,
      `SUMMARY:${escape(title)}`,
      `DESCRIPTION:${escape([body, details, link].filter(Boolean).join('\n'))}`,
      ...(link ? [`URL:${link}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escape(title)}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="dodger-move-reminders.ics"',
      'Cache-Control': 'no-store',
    },
  })
}
