import { describe, expect, it } from 'vitest'
import { band, fmtScore, gradeScore, METER_PENALTY } from '../src/engine/grade.ts'

const zones = { green: 5, yellow: 9, red: 14 }

describe('spot scores', () => {
  it('gives full marks only for a long stay on your own block', () => {
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 1, zones })).toBe(100)
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 3, zones })).toBe(95)
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 5, zones })).toBe(89)
  })
  it('scores runway against the best on offer', () => {
    expect(gradeScore({ runwayHours: 30, bestRunwayHours: 30, walkMinutes: 1, zones })).toBe(100)
    expect(gradeScore({ runwayHours: 15, bestRunwayHours: 30, walkMinutes: 1, zones })).toBe(80)
  })
  it('marks down long walks and partial curbs', () => {
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 9, zones })).toBe(73)
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 12, zones })).toBe(66)
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 1, zones, partialCurb: true })).toBe(93)
  })
  it('formats out of 10 and bands by whole number', () => {
    expect([100, 88, 75, 41].map(fmtScore)).toEqual(['10.0', '8.8', '7.5', '4.1'])
    expect([100, 93, 88, 75, 61, 41].map(band)).toEqual([9, 9, 8, 7, 6, 5])
  })
})

describe('metered', () => {
  it('scores a metered curb METER_PENALTY below the same free curb', () => {
    const zones = { green: 5, yellow: 9, red: 14 }
    const g = { runwayHours: 150, bestRunwayHours: 150, walkMinutes: 3, zones }
    expect(gradeScore({ ...g, metered: true })).toBe(gradeScore(g) - METER_PENALTY)
  })
})
