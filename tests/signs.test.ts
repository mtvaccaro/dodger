import { describe, expect, it } from 'vitest'
import { parseSign } from '../src/engine/signs.ts'

const rules = (s: string) => {
  const r = parseSign(s)
  if (r.status !== 'rules') throw new Error(`${s} -> ${r.status}`)
  return r.rules
}

describe('parseSign', () => {
  it('parses single-day street cleaning', () => {
    expect(rules('NO PARKING (SANITATION BROOM SYMBOL) TUESDAY 11:30AM-1PM <-> (SUPERSEDES SP-846C)')).toEqual([
      { kind: 'cleaning', anytime: false, days: [2], start: 690, end: 780 },
    ])
  })

  it('parses multi-day cleaning', () => {
    expect(rules('NO PARKING (SANITATION BROOM SYMBOL) MONDAY TUESDAY THURSDAY FRIDAY 7:30AM-8AM')[0].days).toEqual([
      1, 2, 4, 5,
    ])
  })

  it('parses overnight cleaning with symbols', () => {
    const [r] = rules('NO PARKING (SANITATION BROOM SYMBOL) MOON & STARS (SYMBOLS) TUESDAY FRIDAY 3AM-6AM')
    expect(r).toMatchObject({ kind: 'cleaning', days: [2, 5], start: 180, end: 360 })
  })

  it('treats EXCEPT SUNDAY as Monday to Saturday', () => {
    expect(rules('NO PARKING (SANITATION BROOM SYMBOL) 7:30AM-8AM EXCEPT SUNDAY')[0].days).toEqual([1, 2, 3, 4, 5, 6])
    expect(rules('2 HMP 8AM-7PM EXCEPT SUNDAY')[0]).toMatchObject({ kind: 'meter', start: 480, end: 1140 })
  })

  it('splits a sign with two day groups into two rules', () => {
    const r = rules('2 HMP MONDAY-FRIDAY 4PM-10PM SATURDAY 8AM-10PM')
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ days: [1, 2, 3, 4, 5], start: 960, end: 1320 })
    expect(r[1]).toMatchObject({ days: [6], start: 480, end: 1320 })
  })

  it('marks school-day rules', () => {
    expect(rules('NO STANDING SCHOOL DAYS 7AM-4PM')[0]).toMatchObject({
      kind: 'noStanding',
      days: [1, 2, 3, 4, 5],
      schoolDays: true,
    })
    expect(rules('STAR (SYMBOL) AVO DEPT OF EDUCATION SCHOOL DAYS 7AM-4PM (PUBLIC SCHOOL SIGN)')[0]).toMatchObject({
      kind: 'reserved',
      schoolDays: true,
    })
  })

  it('parses month-limited rules', () => {
    expect(rules('NO STANDING MAY-OCTOBER SATURDAY 2PM-10PM')[0]).toMatchObject({
      days: [6],
      months: [5, 10],
      start: 840,
    })
  })

  it('handles anytime prohibitions and bus stops', () => {
    expect(rules('NO STANDING ANYTIME')[0]).toMatchObject({ kind: 'noStanding', anytime: true })
    expect(rules('NO STOPPING ANYTIME')[0]).toMatchObject({ kind: 'noStopping', anytime: true })
    expect(rules('BUS STOP SIGN (BUS & HANDICAP SYMBOLS) NO STANDING W/ SINGLE ARROW')[0]).toMatchObject({
      anytime: true,
    })
    expect(rules('CAR (SYMBOL) CARSHARE PARKING ONLY OTHERS NO STANDING ANYTIME')[0]).toMatchObject({
      kind: 'reserved',
    })
    expect(rules('HIDDEN DRIVEWAY')[0]).toMatchObject({ kind: 'reserved', anytime: true })
  })

  it('parses commercial and truck loading', () => {
    expect(rules('NLZ (SYMBOL) LOADING ONLY MONDAY-FRIDAY 7AM-7PM SATURDAY 11AM-10PM')).toHaveLength(2)
    expect(rules('TRUCK (SYMBOL) TRUCK LOADING ONLY 5AM-NOON EXCEPT SUNDAY')[0]).toMatchObject({
      kind: 'commercial',
      start: 300,
      end: 720,
    })
    expect(rules('1 HMP COMMERCIAL VEHICLES ONLY MONDAY-FRIDAY 8AM-4PM')[0].kind).toBe('commercial')
  })

  it('reads the farmers market as reserved on Sunday', () => {
    expect(rules('TRUCK (SYMBOL) FARMERS MARKET ONLY SUNDAY 6AM-6PM')[0]).toMatchObject({ kind: 'reserved', days: [0] })
  })

  it('ignores informational signs', () => {
    for (const s of [
      'PAY-BY-CELL LOCATOR NUMBER',
      'LOCAL MTA BUS ROUTE PANEL (TEXT TO BE MODIFIED AS REQUESTED)',
      'OPEN STREETS (INFORMATION SIGN)',
    ])
      expect(parseSign(s).status).toBe('ignored')
  })
})

describe('abbreviated days', () => {
  it('reads TUES & FRI as Tuesday and Friday', () => {
    const r = parseSign('NO PARKING (SANITATION BROOM SYMBOL) TUES & FRI 8:30AM-10AM')
    expect(r.status === 'rules' && r.rules[0].days).toEqual([2, 5])
  })
})

describe('signs from the neighborhoods around Park Slope', () => {
  it('reads taxi, for-hire, ambulette, doctor and agency signs as reserved', () => {
    for (const s of [
      'FHV (SYMBOL) TAXI/FHV 7AM-MIDNIGHT ALL DAYS PICK-UP/DROP-OFF ONLY -->',
      'FHV (SYMBOL) FOR-HIRE VEHICLES ONLY 7PM-MIDNIGHT ALL DAYS <->',
      'CROSS (SYMBOL) AMBULETTE ONLY MONDAY-FRIDAY 7AM-7PM -->',
      'CROSS (SYMBOL) DOCTOR LICENSE PLATES ONLY MONDAY-FRIDAY 7AM-7PM -->',
      'STAR (SYMBOL) AUTHORIZED VEHICLE ONLY  DEPARTMENT OF CORRECTION --> (SUPERSEDES PS-88DA)',
      'TAXI HAILING (SYMBOL) TAXI STAND -->',
    ])
      expect(rules(s)[0].kind).toBe('reserved')
    expect(rules('CROSS (SYMBOL) AMBULETTE ONLY MONDAY-FRIDAY 7AM-7PM -->')[0]).toMatchObject({
      anytime: false,
      days: [1, 2, 3, 4, 5],
      start: 420,
      end: 1140,
    })
  })

  it('treats truck loading with no hours as commercial at all times', () => {
    expect(rules('TRUCK (SYMBOL) TRUCK LOADING ONLY --> (SUPERSEDES SP-3BA & SP-83BA)')[0]).toMatchObject({
      kind: 'commercial',
      anytime: true,
    })
  })

  it('reads a bus layover as no standing, not as the idling notice under it', () => {
    expect(rules('BUS (SYMBOL) MTA BUS LAYOVER ONLY <-> NO ENGINE IDLING MAX FINE $2000')[0]).toMatchObject({
      kind: 'noStanding',
      anytime: true,
    })
    expect(parseSign('ATTENTION DRIVERS 3 MINUTE IDLING LAW ENFORCED MAX FINE $XXXX').status).toBe('ignored')
  })

  it('reads a start time without AM or PM the safe way', () => {
    // Commercial: the longer window, 8:30AM-10PM.
    expect(rules('1 HMP COMMERCIAL VEHICLES  ONLY 8:30-10PM EXCEPT SUNDAY -->')[0]).toMatchObject({
      kind: 'commercial',
      start: 510,
      end: 1320,
    })
    // Street cleaning is always short: 9:30AM-11AM.
    expect(rules('NO PARKING (SANITATION BROOM SYMBOL) 9:30 -11AM FRI <-->')[0]).toMatchObject({
      kind: 'cleaning',
      days: [5],
      start: 570,
      end: 660,
    })
  })

  it('reads a time limit as no parking for a long stay during its window', () => {
    expect(rules('2 HOUR PARKING 8:30AM-7PM EXCEPT SUNDAY <-> (SUPERSEDES SP-146E)')).toEqual([
      { kind: 'noParking', anytime: false, days: [1, 2, 3, 4, 5, 6], start: 510, end: 1140 },
    ])
    expect(rules('1 HOUR PARKING 9AM-7PM MONDAY-SATURDAY')[0]).toMatchObject({ days: [1, 2, 3, 4, 5, 6], start: 540 })
  })

  it('reads parking permitted only in a window as no parking at every other time', () => {
    expect(rules('PARKING PERMITTED WEDNESDAY 8AM-6PM ONLY --> (SUPERSEDES SP-155DA)')).toEqual([
      // Wednesday 6PM to Thursday 8AM, then 8AM round the clock every other day.
      { kind: 'noParking', anytime: false, days: [3], start: 1080, end: 480 },
      { kind: 'noParking', anytime: false, days: [0, 1, 2, 4, 5, 6], start: 480, end: 480 },
    ])
    expect(rules('PARKING PERMITTED MONDAY 7AM-7PM ONLY -->')[0]).toMatchObject({ days: [1], start: 1140, end: 420 })
  })

  it('leaves a parking-permitted sign with no readable window unparsed', () => {
    expect(parseSign('2 HOUR PARKING').status).toBe('unparsed')
    expect(parseSign('PARKING PERMITTED 8AM-6PM 10AM-4PM ONLY').status).toBe('unparsed')
  })
})
