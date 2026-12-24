import { describe, expect, it } from 'vitest'
import { fmtAgo, fmtDuration, fmtMoveTime, fmtMoveTimeParts, fmtStay, fmtWhen } from '../src/ui/format.ts'

describe('fmtMoveTime', () => {
  const now = new Date('2026-12-20T15:00:00Z')
  it('gives the weekday and time within the week', () => {
    expect(fmtMoveTime(new Date('2026-12-22T16:30:00Z'), now)).toBe('Tue 11:30 AM')
  })
  it('keeps the time on a move more than 6.5 days out', () => {
    expect(fmtMoveTime(new Date('2026-12-28T16:30:00Z'), now)).toBe('Dec 28, 11:30 AM')
  })
})

describe('fmtWhen: the same move time format as the parked card (DODGER-255)', () => {
  const now = new Date('2026-12-21T17:00:00Z')
  it('reads like fmtMoveTime, in and past the week', () => {
    for (const iso of ['2026-12-22T16:30:00Z', '2026-12-28T16:30:00Z', '2027-01-07T16:30:00Z'])
      expect(fmtWhen(new Date(iso), now)).toBe(fmtMoveTime(new Date(iso), now))
    expect(fmtWhen(new Date('2027-01-07T16:30:00Z'), now)).toBe('Jan 7, 11:30 AM')
  })
  it('says there is none in a sentence', () => {
    expect(fmtWhen(null, now)).toBe('not in the next 45 days')
  })
})

describe('fmtMoveTimeParts', () => {
  const now = new Date('2026-12-20T15:00:00Z')
  it('keeps a move time within a week whole', () => {
    expect(fmtMoveTimeParts(new Date('2026-12-22T16:30:00Z'), now)).toEqual(['Tue 11:30 AM', null])
  })
  it('splits a far one into date and time', () => {
    expect(fmtMoveTimeParts(new Date('2026-12-28T16:30:00Z'), now)).toEqual(['Dec 28', '11:30 AM'])
  })
})

describe('fmtDuration: one format for every duration (DODGER-244)', () => {
  it('counts minutes, then hours, then days and hours', () => {
    expect(fmtDuration(0.5)).toBe('30 min')
    expect(fmtDuration(5.4)).toBe('5h')
    expect(fmtDuration(26)).toBe('1d 2h')
    expect(fmtDuration(23.7)).toBe('1d')
    expect(fmtDuration(24 * 5 + 11)).toBe('5d 11h')
    expect(fmtDuration(24 * 6)).toBe('6d')
    expect(fmtDuration(Infinity)).toBe('45+ days')
  })
  it('rounds down for a running clock', () => {
    expect(fmtStay(5.9)).toBe('5h')
    expect(fmtStay(24 * 2 + 6.9)).toBe('2d 6h')
    expect(fmtAgo(35 * 60_000)).toBe('35 min')
  })
})
