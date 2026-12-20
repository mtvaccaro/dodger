import type { Reminder } from './reminders.ts'

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')

const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')

const utf8 = new TextEncoder()

/** Fold lines longer than 75 octets, as RFC 5545 requires, without splitting a multi-byte character. */
function fold(line: string): string {
  const out: string[] = []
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

/**
 * One calendar event per reminder, each with an alert at its start. Separate events (rather than one event with
 * three alarms) because some phone calendars keep only the first one or two alarms of an imported event.
 *
 * UIDs are stable per spot and reminder kind, and SEQUENCE grows with each export, so importing again after the
 * move time changes updates the events instead of adding copies. `details` is appended to every description
 * (the spot, and a link back to the app).
 */
export function remindersToIcs(reminders: Reminder[], uidPrefix: string, now = new Date(), details = ''): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Dodger//Parking reminders//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ]
  for (const r of reminders) {
    const end = new Date(r.at.getTime() + 10 * 60_000)
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidPrefix}-${r.kind}@dodger`,
      `DTSTAMP:${stamp(now)}`,
      `SEQUENCE:${Math.floor(now.getTime() / 1000)}`,
      `DTSTART:${stamp(r.at)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${escape(r.title)}`,
      `DESCRIPTION:${escape([r.body, details, r.url].filter(Boolean).join('\n'))}`,
      ...(r.url ? [`URL:${r.url}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escape(r.title)}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

const gstamp = (d: Date) => stamp(d)

/**
 * "Add to Google Calendar" for one reminder: a template link that opens Google Calendar with the event filled in.
 * Google adds its own default alert; the link can't set one.
 */
export function googleCalendarUrl(r: Reminder, details = ''): string {
  const end = new Date(r.at.getTime() + 10 * 60_000)
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: r.title,
    dates: `${gstamp(r.at)}/${gstamp(end)}`,
    details: [r.body, details, r.url].filter(Boolean).join('\n'),
    ctz: 'America/New_York',
  })
  return `https://calendar.google.com/calendar/render?${q}`
}
