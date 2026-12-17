import { describe, expect, it } from 'vitest'
import { band, fmtScore, gradeScore } from '../src/engine/grade.ts'

const zones = { green: 5, yellow: 9, red: 14 }

describe('spot scores', () => {
  it('gives full marks for a long, close, whole curb', () => {
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 3, zones })).toBe(100)
  })
  it('scores runway against the best on offer', () => {
    expect(gradeScore({ runwayHours: 30, bestRunwayHours: 30, walkMinutes: 4, zones })).toBe(100)
    expect(gradeScore({ runwayHours: 15, bestRunwayHours: 30, walkMinutes: 4, zones })).toBe(75)
  })
  it('marks down long walks and partial curbs', () => {
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 9, zones })).toBe(88)
    expect(gradeScore({ runwayHours: 150, bestRunwayHours: 150, walkMinutes: 3, zones, partialCurb: true })).toBe(90)
  })
  it('formats out of 10 and bands by whole number', () => {
    expect([100, 88, 75, 41].map(fmtScore)).toEqual(['10.0', '8.8', '7.5', '4.1'])
    expect([100, 93, 88, 75, 61, 41].map(band)).toEqual([9, 9, 8, 7, 6, 5])
  })
})
