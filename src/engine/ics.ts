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
 */
export function remindersToIcs(reminders: Reminder[], uidPrefix: string, now = new Date()): string {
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
      `DTSTART:${stamp(r.at)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${escape(r.title)}`,
      `DESCRIPTION:${escape(r.url ? `${r.body}\n${r.url}` : r.body)}`,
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
