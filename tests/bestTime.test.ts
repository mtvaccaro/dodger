import { describe, expect, it } from 'vitest'
import { bestMoveWindow } from '../src/engine/bestTime.ts'
import { Calendar } from '../src/engine/calendar.ts'
import { reminderSchedule } from '../src/engine/reminders.ts'
import { parseSign } from '../src/engine/signs.ts'
import { nyInstant } from '../src/engine/time.ts'
import type { BlockFace, Rule } from '../src/engine/types.ts'
import type { WalkInfo, Zone } from '../src/engine/zones.ts'

const rules = (...signs: string[]): Rule[] =>
  signs.flatMap((s) => {
    const r = parseSign(s)
    if (r.status !== 'rules') throw new Error(s)
    return r.rules
  })
const sweep = (when: string) => rules(`NO PARKING (SANITATION BROOM SYMBOL) ${when}`)
const ny = (y: number, m: number, d: number, h: number, min = 0) => nyInstant(y, m, d, h * 60 + min)
/** No suspensions, so the week runs as posted. */
const cal = new Calendar({ schoolHolidays: false, data: { asp: [], schoolYears: [] } })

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
const walkOf = (faces: BlockFace[], zone: Zone = 'green') =>
  new Map<string, WalkInfo>(faces.map((f) => [f.id, { minutes: 4, zone, effort: 4 }]))

// The car's side is swept Wednesday Mar 3 2027 at 9 AM.
const deadline = ny(2027, 3, 3, 9)
const tuesday = [face('t1', sweep('TUESDAY 1PM-2:30PM')), face('t2', sweep('TUESDAY 1PM-2:30PM'))]

const best = (faces: BlockFace[], now = ny(2027, 3, 1, 12), extra: { walk?: Map<string, WalkInfo> } = {}) =>
  bestMoveWindow({
    faces,
    walk: extra.walk ?? walkOf(faces),
    cal,
    now,
    deadline,
    carCurbM: 6,
    includeRed: false,
  })

describe('bestMoveWindow', () => {
  it('suggests moving when blocks near home finish their sweep and stay good past the move time', () => {
    const b = best(tuesday)
    expect(b?.start.toISOString()).toBe(ny(2027, 3, 2, 14, 30).toISOString())
    expect(b?.end.toISOString()).toBe(ny(2027, 3, 2, 16, 30).toISOString())
    // Good until the next Tuesday sweep, six days past the move time.
    expect(b?.goodUntil?.toISOString()).toBe(ny(2027, 3, 9, 13).toISOString())
    expect(b?.faces.sort()).toEqual(['t1', 't2'])
  })

  it('shows nothing when blocks opening at the move time are as good', () => {
    const wednesday = [face('w1', sweep('WEDNESDAY 7:30AM-8:30AM')), face('w2', sweep('WEDNESDAY 7:30AM-8:30AM'))]
    expect(best([...tuesday, ...wednesday])).toBeNull()
  })

  it('needs more than one block opening up', () => {
    expect(best(tuesday.slice(0, 1))).toBeNull()
  })

  it('needs the blocks to last well past the move time', () => {
    // Swept Tuesday afternoon, then again Thursday: only a day past the move time.
    const short = ['s1', 's2'].map((id) => face(id, sweep('TUESDAY THURSDAY 1PM-2:30PM')))
    expect(best(short)).toBeNull()
  })

  it('leaves out sweeps that end in the middle of the night', () => {
    const night = ['n1', 'n2'].map((id) => face(id, sweep('TUESDAY 12AM-3AM')))
    expect(best(night)).toBeNull()
  })

  it('leaves out blocks beyond the walk and blocks with no rules on file', () => {
    expect(best(tuesday, undefined, { walk: walkOf(tuesday, 'red') })).toBeNull()
    const unknown = tuesday.map((f) => ({ ...f, disqualified: 'noData' as const }))
    expect(best(unknown)).toBeNull()
  })

  it('starts now when the window is already open', () => {
    const now = ny(2027, 3, 2, 15)
    const b = best(tuesday, now)
    expect(b?.start.toISOString()).toBe(now.toISOString())
    expect(b?.end.toISOString()).toBe(ny(2027, 3, 2, 16, 30).toISOString())
  })

  it('shows nothing once the window has passed', () => {
    expect(best(tuesday, ny(2027, 3, 2, 17))).toBeNull()
  })

  it('picks the longest stay among several windows', () => {
    // Monday's blocks are good until next Monday; Tuesday's until next Tuesday, which is longer.
    const monday = ['m1', 'm2'].map((id) => face(id, sweep('MONDAY 1PM-2:30PM')))
    const b = best([...monday, ...tuesday], ny(2027, 3, 1, 8))
    expect(b?.start.toISOString()).toBe(ny(2027, 3, 2, 14, 30).toISOString())
  })
})

describe('reminderSchedule with a best time to move', () => {
  const spot = { street: 'Union Street', kind: 'cleaning' as const, sweepEnd: ny(2027, 3, 3, 10, 30) }
  const now = ny(2027, 3, 1, 12)

  it('adds a reminder at the start of the window and keeps the night-before and deadline ones', () => {
    const b = best(tuesday)!
    const r = reminderSchedule(deadline, spot, 'https://x/app/?route=A', now, b)
    expect(r.map((x) => x.kind)).toEqual(['best', 'nightBefore', 'soon', 'now'])
    expect(r[0].at.toISOString()).toBe(b.start.toISOString())
    expect(r[0].title).toBe('Best time to move is now')
    expect(r[0].body).toBe(
      'Blocks near home just got swept and are good until Tue, Mar 9, 1:00 PM. Your car has to move by Wed 9:00 AM.',
    )
    expect(r[1].at.toISOString()).toBe(ny(2027, 3, 2, 20).toISOString())
    expect(r[1].title).toBe('Move your car by 9:00 AM tomorrow')
  })

  it('without a window, sends exactly the three deadline reminders (same push version as before)', () => {
    const none = reminderSchedule(deadline, spot, 'https://x/app/?route=A', now, null)
    expect(JSON.stringify(none)).toBe(JSON.stringify(reminderSchedule(deadline, spot, 'https://x/app/?route=A', now)))
    expect(none.map((x) => x.kind)).toEqual(['nightBefore', 'soon', 'now'])
    expect(none[0].at.toISOString()).toBe(ny(2027, 3, 2, 20).toISOString())
    expect(none[0].title).toBe('Move your car by 9:00 AM tomorrow')
  })

  it('drops the window reminder once it has started', () => {
    const b = best(tuesday)!
    const r = reminderSchedule(deadline, spot, 'https://x/app/?route=A', new Date(b.start.getTime() + 60_000), b)
    expect(r.map((x) => x.kind)).toEqual(['nightBefore', 'soon', 'now'])
  })
})
