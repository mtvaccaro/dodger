import { describe, expect, it } from 'vitest'
import { Calendar } from '../src/engine/calendar.ts'
import { skipReminders } from '../src/engine/reminders.ts'
import { activeCleaningEnd, nextTicketable, sweepOutlook } from '../src/engine/runway.ts'
import { parseSign } from '../src/engine/signs.ts'
import { nyInstant } from '../src/engine/time.ts'
import type { Rule } from '../src/engine/types.ts'

const rules = (...signs: string[]): Rule[] =>
  signs.flatMap((s) => {
    const r = parseSign(s)
    if (r.status !== 'rules') throw new Error(s)
    return r.rules
  })
const ny = (y: number, m: number, d: number, h: number, min = 0) => nyInstant(y, m, d, h * 60 + min)
const cal = new Calendar({ schoolHolidays: true })
const next = (r: Rule[], from: Date, c = cal) => nextTicketable(r, from, c)?.at.toISOString()

describe('nextTicketable', () => {
  const tue = rules('NO PARKING (SANITATION BROOM SYMBOL) TUESDAY 9AM-10:30AM')
  const fri = rules('NO PARKING (SANITATION BROOM SYMBOL) FRIDAY 11:30AM-1PM')

  it('finds the next weekly cleaning', () => {
    expect(next(tue, ny(2026, 12, 21, 10))).toBe(ny(2026, 12, 22, 9).toISOString())
  })

  it('gives a parking-permitted curb only its permitted window', () => {
    const wed = rules('PARKING PERMITTED WEDNESDAY 8AM-6PM ONLY -->')
    // Wed Jan 6 2027, 10AM: legal until 6PM.
    expect(next(wed, ny(2027, 1, 6, 10))).toBe(ny(2027, 1, 6, 18).toISOString())
    // Tuesday night and Thursday morning are both outside the window.
    expect(next(wed, ny(2027, 1, 5, 23))).toBe(ny(2027, 1, 5, 23).toISOString())
    expect(next(wed, ny(2027, 1, 7, 7))).toBe(ny(2027, 1, 7, 7).toISOString())
  })

  it('returns now when a window is already in force', () => {
    const now = ny(2026, 12, 22, 9, 30)
    expect(next(tue, now)).toBe(now.toISOString())
  })

  it('bridges Christmas and New Year suspensions on a Friday block', () => {
    // Fri Dec 25 2026 and Fri Jan 1 2027 are both suspended, so the next cleaning is Fri Jan 8.
    expect(next(fri, ny(2026, 12, 24, 14))).toBe(ny(2027, 1, 8, 11, 30).toISOString())
  })

  it('honors user-added snow suspensions', () => {
    const snow = new Calendar({ schoolHolidays: true, edits: { addSuspensions: ['2026-12-22'] } })
    expect(next(tue, ny(2026, 12, 21, 10), snow)).toBe(ny(2026, 12, 29, 9).toISOString())
  })

  it('skips school-day rules during winter recess only when the toggle is on', () => {
    const school = rules('NO STANDING SCHOOL DAYS 7AM-4PM')
    const from = ny(2026, 12, 23, 17)
    expect(next(school, from)).toBe(ny(2027, 1, 4, 7).toISOString())
    expect(next(school, from, new Calendar({ schoolHolidays: false }))).toBe(ny(2026, 12, 24, 7).toISOString())
  })

  it('treats meters as off on Sundays and major holidays', () => {
    const meter = rules('2 HMP 8AM-7PM EXCEPT SUNDAY')
    expect(next(meter, ny(2026, 12, 26, 20))).toBe(ny(2026, 12, 28, 8).toISOString())
    // Thanksgiving 2027 is Thu Nov 25 (major), so Wed evening runs to Fri 8 AM.
    expect(next(meter, ny(2027, 11, 24, 20))).toBe(ny(2027, 11, 26, 8).toISOString())
  })

  it('keeps cleaning off on Sundays even when the sign says Monday-Saturday', () => {
    const daily = rules('NO PARKING (SANITATION BROOM SYMBOL) 7:30AM-8AM EXCEPT SUNDAY')
    expect(next(daily, ny(2027, 1, 9, 9))).toBe(ny(2027, 1, 11, 7, 30).toISOString())
  })

  it('handles overnight cleaning windows', () => {
    const night = rules('NO PARKING (SANITATION BROOM SYMBOL) MOON & STARS (SYMBOLS) TUESDAY FRIDAY 3AM-6AM')
    expect(next(night, ny(2027, 1, 11, 23))).toBe(ny(2027, 1, 12, 3).toISOString())
  })

  it('stays correct across the March DST change', () => {
    const mon = rules('NO PARKING (SANITATION BROOM SYMBOL) MONDAY 8:30AM-10AM')
    // DST begins Sun Mar 14 2027; Mon 8:30 EDT is 12:30 UTC.
    expect(next(mon, ny(2027, 3, 13, 12))).toBe('2027-03-15T12:30:00.000Z')
  })

  it('picks the earliest of several rules', () => {
    const r = rules('NO PARKING (SANITATION BROOM SYMBOL) THURSDAY 11:30AM-1PM', '2 HMP 9AM-7PM EXCEPT SUNDAY')
    expect(nextTicketable(r, ny(2027, 1, 13, 20), cal)?.rule.kind).toBe('meter')
  })

  it('returns null for a face with no time rules', () => {
    expect(nextTicketable([], ny(2027, 1, 13, 20), cal)).toBeNull()
  })
})

describe('activeCleaningEnd', () => {
  it('reports when the current cleaning window ends', () => {
    const tue = rules('NO PARKING (SANITATION BROOM SYMBOL) TUESDAY 9AM-10:30AM')
    expect(activeCleaningEnd(tue, ny(2027, 1, 12, 10, 15), cal)?.toISOString()).toBe(
      ny(2027, 1, 12, 10, 30).toISOString(),
    )
    expect(activeCleaningEnd(tue, ny(2027, 1, 12, 11), cal)).toBeNull()
  })
})

describe('partial-block rules', async () => {
  const { bestStretch, rulesAt } = await import('../src/engine/stretch.ts')
  const cleaning = { kind: 'cleaning', anytime: false, days: [1], start: 690, end: 780 } as const
  const school = {
    kind: 'noStanding',
    anytime: false,
    days: [1, 2, 3, 4, 5],
    start: 420,
    end: 960,
    schoolDays: true,
    spans: [[0, 75]],
  } as const
  const rules = [cleaning, school] as unknown as import('../src/engine/types.ts').Rule[]

  it('applies a partial rule only inside its stretch', () => {
    expect(rulesAt(rules, 40)).toHaveLength(2)
    expect(rulesAt(rules, 150)).toEqual([rules[0]])
  })

  it('picks the stretch that avoids the partial rule', () => {
    const s = bestStretch(rules, 230, 6.4, (rs) => -rs.length)
    expect(s.fromM).toBe(75)
    expect(s.toM).toBe(224)
    expect(s.avoided).toEqual([rules[1]])
  })

  it('treats a face with no partial rules as one stretch', () => {
    const s = bestStretch([rules[0]], 230, 6.4, () => 0)
    expect([s.fromM, s.toM, s.avoided.length]).toEqual([6, 224, 0])
  })
})

describe('partial rules with gaps', async () => {
  const { bestStretch } = await import('../src/engine/stretch.ts')
  it('does not treat a gap between partial rules as free parking', () => {
    const meter = { kind: 'meter', anytime: false, days: [1, 2, 3, 4, 5], start: 480, end: 1140, spans: [[0, 40]] }
    const loading = {
      kind: 'commercial',
      anytime: false,
      days: [1, 2, 3, 4, 5],
      start: 420,
      end: 960,
      spans: [[120, 200]],
    }
    const rules = [meter, loading] as unknown as import('../src/engine/types.ts').Rule[]
    const s = bestStretch(rules, 210, 6.4, (rs) => (rs.length ? 0 : Infinity))
    expect(s.rules.length).toBeGreaterThan(0)
  })
})

describe('sweepOutlook', () => {
  const fri = rules('NO PARKING (SANITATION BROOM SYMBOL) FRIDAY 11:30AM-1PM')
  const tueFri = rules('NO PARKING (SANITATION BROOM SYMBOL) TUES & FRI 8:30AM-10AM')

  it('lists the Christmas and New Year sweeps called off before the next one', () => {
    const o = sweepOutlook(fri, ny(2026, 12, 21, 9), cal)
    expect(o.next?.start.toISOString()).toBe(ny(2027, 1, 8, 11, 30).toISOString())
    expect(o.skipped.map((s) => s.reason)).toEqual(['Christmas Day', "New Year's Day"])
  })

  it('has nothing skipped in an ordinary week', () => {
    const o = sweepOutlook(tueFri, ny(2026, 12, 14, 12), cal)
    expect(o.next?.start.toISOString()).toBe(ny(2026, 12, 15, 8, 30).toISOString())
    expect(o.skipped).toEqual([])
  })

  it('counts a suspension you added', () => {
    const snow = new Calendar({ schoolHolidays: true, edits: { addSuspensions: ['2026-12-15'] } })
    const o = sweepOutlook(tueFri, ny(2026, 12, 14, 12), snow)
    expect(o.skipped.map((s) => s.reason)).toEqual(['Suspended'])
    expect(o.next?.start.toISOString()).toBe(ny(2026, 12, 18, 8, 30).toISOString())
  })

  it('counts a snow suspension from 311, with its reason', () => {
    const live = new Calendar({ schoolHolidays: true, edits: { live: [{ date: '2026-12-15', reason: 'snow' }] } })
    const o = sweepOutlook(tueFri, ny(2026, 12, 14, 12), live)
    expect(o.skipped.map((s) => s.reason)).toEqual(['snow'])
    expect(o.next?.start.toISOString()).toBe(ny(2026, 12, 18, 8, 30).toISOString())
  })

  it('is empty for a curb with no street cleaning', () => {
    expect(sweepOutlook(rules('NO PARKING 7AM-7PM EXCEPT SUNDAY'), ny(2026, 12, 14, 12), cal)).toEqual({
      next: null,
      skipped: [],
    })
  })
})

describe('skipReminders', () => {
  const fri = rules('NO PARKING (SANITATION BROOM SYMBOL) FRIDAY 11:30AM-1PM')
  const tue = rules('NO PARKING (SANITATION BROOM SYMBOL) TUESDAY 9AM-10:30AM')
  const tueFri = rules('NO PARKING (SANITATION BROOM SYMBOL) TUES & FRI 8:30AM-10AM')
  const skips = (r: Rule[], from: Date, c = cal) =>
    skipReminders(sweepOutlook(r, from, c).skipped, nextTicketable(r, from, c)!.at, '5th Street', from)

  it('sends one at 7 PM the evening before each called-off sweep, with the new move-by time', () => {
    const s = skips(tueFri, ny(2026, 12, 23, 12))
    expect(s).toHaveLength(1)
    expect(s[0].at.toISOString()).toBe(ny(2026, 12, 24, 19).toISOString())
    expect(s[0].title).toBe('No sweeping tomorrow')
    expect(s[0].body).toBe(
      'Alternate side parking is suspended for Christmas Day. Your car on 5th Street can stay until Tue 8:30 AM.',
    )
  })

  it('covers every skipped sweep before the deadline, with the date when it is over a week away', () => {
    const s = skips(fri, ny(2026, 12, 21, 9))
    expect(s.map((x) => x.at.toISOString())).toEqual([ny(2026, 12, 24, 19).toISOString(), ny(2026, 12, 31, 19).toISOString()])
    expect(s[0].body).toContain('until Fri, Jan 8, 11:30 AM.')
    expect(s[1].body).toContain("for New Year's Day.")
  })

  it('sends nothing when the holiday is not one of the curb’s sweep days', () => {
    expect(skips(tue, ny(2026, 12, 21, 12))).toEqual([])
    expect(skips(tue, ny(2026, 12, 23, 12))).toEqual([])
  })

  it('drops one whose evening has passed', () => {
    expect(skips(tueFri, ny(2026, 12, 24, 20))).toEqual([])
  })

  it('leaves the reason out for a suspension you added', () => {
    const snow = new Calendar({ schoolHolidays: true, edits: { addSuspensions: ['2026-12-15'] } })
    const s = skips(tueFri, ny(2026, 12, 14, 12), snow)
    expect(s[0].body).toBe('Your car on 5th Street can stay until Fri 8:30 AM.')
  })
})
