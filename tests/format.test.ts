import { describe, expect, it } from 'vitest'
import { fmtMoveTime } from '../src/ui/format.ts'

describe('fmtMoveTime', () => {
  const now = new Date('2026-12-20T15:00:00Z')
  it('gives the weekday and time within the week', () => {
    expect(fmtMoveTime(new Date('2026-12-22T16:30:00Z'), now)).toBe('Tue 11:30 AM')
  })
  it('keeps the time on a move more than 6.5 days out', () => {
    expect(fmtMoveTime(new Date('2026-12-28T16:30:00Z'), now)).toBe('Dec 28, 11:30 AM')
  })
})
