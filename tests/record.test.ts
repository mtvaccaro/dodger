import { describe, expect, it } from 'vitest'
import {
  addMonths,
  legalHours,
  liveStay,
  monthOf,
  monthSummary,
  newRecords,
  records,
  type Stay,
} from '../src/engine/record.ts'
import { nyInstant } from '../src/engine/time.ts'

/** Noon in New York on a day of 2026 or 2027. */
const at = (month: number, day: number, hour = 12, year = 2026) => nyInstant(year, month, day, hour * 60)
const stay = (
  from: Date,
  to: Date,
  o: Partial<Stay> = {},
): Stay => ({ place: 'Carroll St', parkedAt: from, leftAt: to, deadline: to, deadlineKind: 'cleaning', ticket: false, ...o })

describe('legalHours', () => {
  it('counts a stay up to the move time, never past it', () => {
    expect(legalHours(stay(at(12, 1), at(12, 3)))).toBe(48)
    expect(legalHours(stay(at(12, 1), at(12, 5), { deadline: at(12, 3) }))).toBe(48)
    expect(legalHours(stay(at(12, 1), at(12, 2), { deadline: at(12, 3) }))).toBe(24)
    expect(legalHours(stay(at(12, 1), at(12, 2), { deadline: null }))).toBe(24)
  })
})

describe('liveStay', () => {
  it('measures time parked against the legal window', () => {
    const s = liveStay({ parkedAt: at(12, 1), deadline: at(12, 5) }, at(12, 2))
    expect(s).toEqual({ hours: 24, totalHours: 96, fraction: 0.25, overdue: false })
  })
  it('caps the meter at full once the move time passes', () => {
    const s = liveStay({ parkedAt: at(12, 1), deadline: at(12, 2) }, at(12, 3))
    expect(s.fraction).toBe(1)
    expect(s.overdue).toBe(true)
  })
  it('has no meter without a move time', () => {
    expect(liveStay({ parkedAt: at(12, 1), deadline: null }, at(12, 2))).toMatchObject({
      hours: 24,
      totalHours: null,
      fraction: null,
    })
  })
})

describe('months', () => {
  it('wraps the year', () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 })
  })
  it('uses New York time for the month', () => {
    // 11 PM on Nov 30 in New York is already December in UTC.
    expect(monthOf(nyInstant(2026, 11, 30, 23 * 60))).toEqual({ year: 2026, month: 11 })
  })
})

describe('monthSummary', () => {
  const dec = { year: 2026, month: 12 }
  it('marks parked, moved, unknown and future days', () => {
    const history = [stay(at(12, 2), at(12, 4)), stay(at(12, 6), at(12, 9))]
    const m = monthSummary(history, { parkedAt: at(12, 9, 14) }, dec, at(12, 11))
    expect(m.days.slice(0, 12)).toEqual([
      'none',
      'parked',
      'parked',
      'moved',
      'none',
      'parked',
      'parked',
      'parked',
      'moved',
      'parked',
      'parked',
      'future',
    ])
    expect(m.days).toHaveLength(31)
    expect(m.moves).toBe(2)
    expect(m.daysPerSpot).toBe(2.5)
    expect(m.hasData).toBe(true)
  })
  it('counts a stay against the month the car left in', () => {
    const m = monthSummary([stay(at(11, 28), at(12, 2))], null, { year: 2026, month: 11 }, at(12, 10))
    expect(m.moves).toBe(0)
    expect(m.daysPerSpot).toBeNull()
    expect(m.hasData).toBe(true)
    expect(m.days.slice(26)).toEqual(['none', 'parked', 'parked', 'parked'])
  })
  it('caps each stay at its move time in the average', () => {
    const m = monthSummary([stay(at(12, 1), at(12, 5), { deadline: at(12, 2) })], null, dec, at(12, 20))
    expect(m.daysPerSpot).toBe(1)
  })
  it('knows a month with no spots saved', () => {
    const m = monthSummary([], null, dec, at(12, 20))
    expect(m.hasData).toBe(false)
    expect(m.days.filter((d) => d === 'none')).toHaveLength(20)
  })
})

describe('records', () => {
  it('has none before the first move', () => {
    expect(records([], { parkedAt: at(12, 1) }, at(12, 2))).toEqual({
      longestStay: null,
      fewestMoves: null,
      beforeSweep: { before: 0, of: 0 },
    })
  })
  it('keeps the longest legal stay without a ticket', () => {
    const r = records(
      [
        stay(at(12, 1), at(12, 3), { place: 'A' }),
        stay(at(12, 3), at(12, 10), { place: 'B', ticket: true }),
        stay(at(12, 10), at(12, 20), { place: 'C', deadline: at(12, 13) }),
      ],
      null,
      at(12, 21),
    )
    expect(r.longestStay).toEqual({ hours: 72, place: 'C', leftAt: at(12, 20) })
  })
  it('counts only complete months after the first for the fewest moves', () => {
    const history = [
      // October: the first month, one move. Doesn't count.
      stay(at(10, 20), at(10, 25)),
      // November: three moves.
      stay(at(10, 25), at(11, 5)),
      stay(at(11, 5), at(11, 12)),
      stay(at(11, 12), at(11, 20)),
      // December: two moves.
      stay(at(11, 20), at(12, 3)),
      stay(at(12, 3), at(12, 10)),
      // January: one move so far, but the month isn't over.
      stay(at(12, 10), at(1, 5, 12, 2027)),
    ]
    const r = records(history, { parkedAt: at(1, 5, 13, 2027) }, at(1, 9, 12, 2027))
    expect(r.fewestMoves).toEqual({ year: 2026, month: 12, moves: 2 })
  })
  it('counts a month parked legally throughout as zero moves', () => {
    const r = records(
      [stay(at(10, 20), at(10, 25))],
      { parkedAt: at(10, 25, 13), deadline: at(12, 2) },
      at(12, 5),
    )
    expect(r.fewestMoves).toEqual({ year: 2026, month: 11, moves: 0 })
  })
  it('doesn’t count the days a car stays saved past its move time', () => {
    // Saved Oct 25 and never moved in Dodger, but the move time was Oct 28: November has no legal days.
    const r = records([stay(at(10, 20), at(10, 25))], { parkedAt: at(10, 25, 13), deadline: at(10, 28) }, at(12, 5))
    expect(r.fewestMoves).toBeNull()
  })
  it('needs a spot saved on 20 days of the month', () => {
    // November: one 3-day stay, then nothing. Too little to hold a record.
    expect(records([stay(at(9, 20), at(9, 25)), stay(at(11, 1), at(11, 3))], null, at(12, 5)).fewestMoves).toBeNull()
    // Nov 1 to Nov 21 is 21 days with a spot saved.
    const enough = records([stay(at(9, 20), at(9, 25)), stay(at(11, 1), at(11, 21))], null, at(12, 5))
    expect(enough.fewestMoves).toEqual({ year: 2026, month: 11, moves: 1 })
    // Nov 1 to Nov 19 (noon) is 19 days.
    expect(records([stay(at(9, 20), at(9, 25)), stay(at(11, 1), at(11, 19))], null, at(12, 5)).fewestMoves).toBeNull()
  })
  it('stops counting a stay with no move time at 45 days', () => {
    const r = records([stay(at(1, 1), at(6, 1), { deadline: null })], null, at(6, 2))
    expect(r.longestStay?.hours).toBe(45 * 24)
    expect(legalHours(stay(at(1, 1), at(1, 3), { deadline: null }))).toBe(48)
  })
  it('counts moves before the sweep among street-cleaning stays only', () => {
    const r = records(
      [
        stay(at(12, 1), at(12, 3)),
        stay(at(12, 3), at(12, 6), { deadline: at(12, 5) }),
        stay(at(12, 6), at(12, 8), { deadlineKind: 'meter' }),
        stay(at(12, 8), at(12, 9), { deadline: null, deadlineKind: null }),
      ],
      null,
      at(12, 10),
    )
    expect(r.beforeSweep).toEqual({ before: 1, of: 2 })
  })
})

describe('newRecords', () => {
  it('reports a first record and a better one, not a tie', () => {
    const none = records([], null, at(12, 10))
    const one = records([stay(at(12, 1), at(12, 3))], null, at(12, 10))
    const tie = records([stay(at(12, 1), at(12, 3)), stay(at(12, 3), at(12, 5))], null, at(12, 10))
    const better = records([stay(at(12, 1), at(12, 3)), stay(at(12, 3), at(12, 8))], null, at(12, 10))
    expect(newRecords(none, one)).toEqual([{ kind: 'longest_stay', first: true }])
    expect(newRecords(one, tie)).toEqual([])
    expect(newRecords(one, better)).toEqual([{ kind: 'longest_stay', first: false }])
  })
})
