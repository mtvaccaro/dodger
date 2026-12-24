import { describe, expect, it } from 'vitest'
import { Calendar } from '../src/engine/calendar.ts'
import { tripReminder } from '../src/engine/reminders.ts'
import { parseSign } from '../src/engine/signs.ts'
import { nyInstant } from '../src/engine/time.ts'
import { carCoversTrip, tripOutlook, tripSpan, tripValid } from '../src/engine/trip.ts'
import type { BlockFace, Rule } from '../src/engine/types.ts'
import type { WalkInfo } from '../src/engine/zones.ts'

const sweep = (when: string): Rule[] => {
  const r = parseSign(`NO PARKING (SANITATION BROOM SYMBOL) ${when}`)
  if (r.status !== 'rules') throw new Error(when)
  return r.rules
}
const ny = (y: number, m: number, d: number, h: number, min = 0) => nyInstant(y, m, d, h * 60 + min)
const plain = new Calendar({ schoolHolidays: false, data: { asp: [], schoolYears: [] } })

const face = (id: string, r: Rule[], extra: Partial<BlockFace> = {}): BlockFace => ({
  id,
  segment: 0,
  side: 'L',
  name: id,
  from: '',
  to: '',
  curbM: 80,
  usableM: 80,
  hydrants: 0,
  density: 20,
  rules: r,
  disqualified: null,
  signCount: 1,
  ...extra,
})
const walkOf = (faces: BlockFace[]) =>
  new Map<string, WalkInfo>(faces.map((f) => [f.id, { minutes: 4, zone: 'green', effort: 4 }]))

// Away Thursday Mar 4 to Monday Mar 8, 2027.
const trip = { from: '2027-03-04', until: '2027-03-08' }
const now = ny(2027, 3, 1, 12)

describe('tripSpan', () => {
  it('runs from 5 PM the evening before you leave to the end of the day you’re back', () => {
    const s = tripSpan(trip, now)
    expect(s.parkAt.toISOString()).toBe(ny(2027, 3, 3, 17).toISOString())
    expect(s.leave.toISOString()).toBe(ny(2027, 3, 4, 0).toISOString())
    expect(s.back.toISOString()).toBe(ny(2027, 3, 9, 0).toISOString())
  })

  it('parks now when that evening has passed', () => {
    const late = ny(2027, 3, 3, 20)
    expect(tripSpan(trip, late).parkAt.toISOString()).toBe(late.toISOString())
  })
})

describe('tripValid', () => {
  it('needs dates in order and a trip that isn’t over', () => {
    expect(tripValid(trip, now)).toBe(true)
    expect(tripValid({ from: '2027-03-08', until: '2027-03-04' }, now)).toBe(false)
    expect(tripValid(trip, ny(2027, 3, 9, 1))).toBe(false)
    expect(tripValid(null, now)).toBe(false)
  })
})

describe('tripOutlook', () => {
  const tuesday = face('tue', sweep('TUESDAY 1PM-2:30PM'))
  const monday = face('mon', sweep('MONDAY 9AM-10:30AM'))
  const noSweep = face('none', [], { noSweep: true })
  const unknown = face('unknown', [], { disqualified: 'noData' })
  const { parkAt, back } = tripSpan(trip, now)
  const outlook = (faces: BlockFace[], cal = plain) =>
    tripOutlook({ faces, walk: walkOf(faces), cal, parkAt, back, carCurbM: 6, includeRed: false })

  it('finds the blocks that stay legal the whole trip, longest first', () => {
    // Tuesday's sweep comes after the trip; Monday's lands on the day you're back.
    const o = outlook([monday, tuesday, noSweep, unknown])
    expect(o.faces).toEqual(['none', 'tue'])
    expect(o.longest).toBeNull()
  })

  it('counts a suspension during the trip', () => {
    const snow = new Calendar({
      schoolHolidays: false,
      data: { asp: [{ date: '2027-03-08', name: 'snow' }], schoolYears: [] },
    })
    expect(outlook([monday], snow).faces).toEqual(['mon'])
  })

  it('says how long the best block lasts when none lasts the trip', () => {
    const o = outlook([monday])
    expect(o.faces).toEqual([])
    expect(o.longest?.toISOString()).toBe(ny(2027, 3, 8, 9).toISOString())
  })

  it('says a car with no move time in the trip is covered', () => {
    expect(carCoversTrip(null, back)).toBe(true)
    expect(carCoversTrip(ny(2027, 3, 9, 13), back)).toBe(true)
    expect(carCoversTrip(ny(2027, 3, 6, 9), back)).toBe(false)
  })
})

describe('tripReminder', () => {
  const span = tripSpan(trip, now)

  it('warns two evenings before you leave when the spot runs out while you’re away', () => {
    const r = tripReminder(span, ny(2027, 3, 6, 9), 'Union Street', now)
    expect(r?.kind).toBe('trip')
    expect(r?.at.toISOString()).toBe(ny(2027, 3, 2, 19).toISOString())
    expect(r?.title).toBe('Your spot runs out while you’re away')
    expect(r?.body).toBe(
      'Union Street is ticketable from Sat 9:00 AM. Find a spot that lasts through Mon, Mar 8 before you go.',
    )
  })

  it('warns the evening before when two evenings before has passed', () => {
    const r = tripReminder(span, ny(2027, 3, 6, 9), 'Union Street', ny(2027, 3, 2, 20))
    expect(r?.at.toISOString()).toBe(ny(2027, 3, 3, 19).toISOString())
  })

  it('says when the spot runs out on the day you’re back', () => {
    const r = tripReminder(span, ny(2027, 3, 9, 13), 'Union Street', now)
    expect(r?.at.toISOString()).toBe(ny(2027, 3, 8, 9).toISOString())
    expect(r?.title).toBe('Your car is good until Tue 1:00 PM')
  })

  it('leaves a spot that runs out before you leave to the move reminders', () => {
    expect(tripReminder(span, ny(2027, 3, 2, 9), 'Union Street', now)).toBeNull()
  })
})
