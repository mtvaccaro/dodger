import { describe, expect, it } from 'vitest'
import { remindersToIcs } from '../src/engine/ics.ts'
import { reminderSchedule } from '../src/engine/reminders.ts'
import { nearestFace } from '../src/engine/snap.ts'
import { nyInstant } from '../src/engine/time.ts'
import { gridDataset } from './fixture.ts'

describe('reminderSchedule', () => {
  const deadline = nyInstant(2027, 1, 26, 9 * 60) // Tue 9:00 AM
  const url = 'https://dodger.example/?route=A'

  const spot = { street: 'Union St', kind: 'cleaning' as const, sweepEnd: nyInstant(2027, 1, 26, 10 * 60 + 30) }

  it('schedules 8 PM the night before, 45 minutes and 10 minutes ahead', () => {
    const r = reminderSchedule(deadline, spot, url, nyInstant(2027, 1, 25, 12 * 60))
    expect(r.map((x) => x.kind)).toEqual(['nightBefore', 'soon', 'now'])
    expect(r[0].at.toISOString()).toBe(nyInstant(2027, 1, 25, 20 * 60).toISOString())
    expect(r[1].at.toISOString()).toBe(nyInstant(2027, 1, 26, 8 * 60 + 15).toISOString())
    expect(r[2].at.toISOString()).toBe(nyInstant(2027, 1, 26, 8 * 60 + 50).toISOString())
    expect(r[1].url).toBe(url)
    expect(r[0].title).toBe('Move your car by 9:00 AM tomorrow')
    expect(r[0].body).toBe('Union St gets swept 9:00–10:30 AM.')
    expect(r[1].title).toBe('Sweeper in 45 minutes')
    expect(r[2].body).toBe('Move now and skip the $65 ticket.')
  })

  it('names the rule plainly when it is not a sweep', () => {
    const r = reminderSchedule(deadline, { street: 'Union St', kind: 'noParking' }, url, nyInstant(2027, 1, 25, 12 * 60))
    expect(r[0].body).toBe('Union St turns ticketable at 9:00 AM.')
    expect(r[2].body).not.toContain('$65')
  })

  it('drops stages already past', () => {
    const r = reminderSchedule(deadline, spot, url, nyInstant(2027, 1, 25, 21 * 60))
    expect(r.map((x) => x.kind)).toEqual(['soon', 'now'])
  })
})

describe('remindersToIcs', () => {
  it('writes one event with an alert per reminder', () => {
    const r = reminderSchedule(
      nyInstant(2027, 1, 26, 9 * 60),
      { street: 'Union Street, 6th Avenue → 7th Avenue, right curb, a long label that needs folding', kind: null },
      'https://x/?route=A',
      nyInstant(2027, 1, 25, 12 * 60),
    )
    const ics = remindersToIcs(r, 'park1', new Date('2027-01-25T17:00:00Z'))
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3)
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(3)
    expect(ics).toContain('DTSTART:20270126T131500Z')
    expect(ics.replace(/\r\n /g, '')).toContain('Union Street\\, 6th Avenue → 7th Avenue')
    expect(remindersToIcs([{ ...r[0], title: 'a;b' }], 'x')).toContain('SUMMARY:a\\;b')
    const enc = new TextEncoder()
    expect(ics.split('\r\n').every((l) => enc.encode(l).length <= 75)).toBe(true)
  })
})

describe('nearestFace', () => {
  it('picks the curb side of the point', () => {
    const ds = gridDataset()
    const [a, b] = [ds.nodes[0], ds.nodes[1]]
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    // Segment 0 runs east; north of it is the left curb.
    expect(nearestFace(ds, [mid[0], mid[1] + 0.00005])?.face.id).toBe('0L')
    expect(nearestFace(ds, [mid[0], mid[1] - 0.00005])?.face.id).toBe('0R')
    expect(nearestFace(ds, [mid[0], mid[1] + 0.01])).toBeNull()
  })
})
