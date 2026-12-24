import { describe, expect, it } from 'vitest'
import { fromWire, prefsToWire, reconcile, toWire, type Local, type ServerCopy, type WireCar, type WireMove } from '../src/store/merge.ts'
import type { MoveRecord, ParkedCar } from '../src/store/parking.ts'
import type { Prefs } from '../src/store/prefs.ts'

const T = (h: number) => new Date(Date.UTC(2026, 11, 1, h))

const prefs = (over: Partial<Prefs> = {}): Prefs => ({
  onboarded: true,
  welcomed: true,
  home: [-73.98, 40.67],
  zones: { green: 5, yellow: 9, red: 14 } as Prefs['zones'],
  paintedCells: null,
  calendarEdits: {},
  expandRed: false,
  alerts: { nightBefore: true, soon: true, now: true },
  driveView: '3d',
  signPhotoShare: false,
  trip: null,
  ...over,
})

const car = (id: string, parkedH: number, over: Partial<ParkedCar> = {}): ParkedCar => ({
  id,
  at: [-73.98, 40.67],
  faceId: 'f1',
  place: 'Union Street',
  parkedAt: T(parkedH),
  deadline: T(parkedH + 30),
  deadlineKind: 'cleaning',
  walkMinutes: 4,
  runwayHours: 30,
  hasPhoto: false,
  ...over,
})
const move = (id: string, parkedH: number, leftH: number, ticket = false): MoveRecord => ({ ...car(id, parkedH), leftAt: T(leftH), ticket })
const wire = (c: ParkedCar) => toWire(c) as WireCar
const wireMove = (m: MoveRecord) => toWire(m) as WireMove

const local = (over: Partial<Local> = {}): Local => ({
  prefs: prefs(),
  car: null,
  history: [],
  prefsUpdatedAt: null,
  carDirty: false,
  ...over,
})
const server = (over: Partial<ServerCopy> = {}): ServerCopy => ({ prefs: null, car: null, history: [], ...over })

describe('wire format', () => {
  it('sends dates as ISO strings and keeps the photo, push and calendar fields on the device', () => {
    const c = car('a', 1, { hasPhoto: true, pushFor: 'x', calendarFor: 'y', sweepEnd: T(3) })
    const w = toWire(c)
    expect(w.parkedAt).toBe(T(1).toISOString())
    expect(w.sweepEnd).toBe(T(3).toISOString())
    expect(w).not.toHaveProperty('hasPhoto')
    expect(w).not.toHaveProperty('pushFor')
    expect(w).not.toHaveProperty('calendarFor')
    const back = fromWire<ParkedCar>(JSON.parse(JSON.stringify(w)), c)
    expect(back).toEqual(c)
    expect(fromWire<ParkedCar>(w as WireCar).hasPhoto).toBe(false)
  })

  it('keeps the live 311 status off the server', () => {
    const p = prefs({ calendarEdits: { addSuspensions: ['2026-12-25'], live: [{ date: '2026-12-02' } as never] } })
    expect(prefsToWire(p).calendarEdits).toEqual({ addSuspensions: ['2026-12-25'] })
  })
})

describe('first sign-in', () => {
  it('uploads everything when the server is empty', () => {
    const h = [move('m1', 1, 5), move('m2', 6, 9)]
    const p = reconcile(local({ car: car('c', 10), history: h }), server())
    expect(p.uploadPrefs).toBe(true)
    expect(p.uploadCar?.id).toBe('c')
    expect(p.uploadMoves.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(p.parkingChanged).toBe(false)
  })

  it('a fresh device takes the server’s prefs, car and history', () => {
    const p = reconcile(
      local({ prefs: prefs({ onboarded: false, home: null }) }),
      server({
        prefs: { data: prefsToWire(prefs({ expandRed: true })), updatedAt: T(2).toISOString() },
        car: wire(car('c', 10)),
        history: [wireMove(move('m1', 1, 5))],
      }),
    )
    expect(p.uploadPrefs).toBe(false)
    expect(p.prefs?.expandRed).toBe(true)
    expect(p.prefsUpdatedAt).toBe(T(2).toISOString())
    expect(p.car?.id).toBe('c')
    expect(p.car?.parkedAt).toEqual(T(10))
    expect(p.history.map((m) => m.id)).toEqual(['m1'])
    expect(p.uploadCar).toBeNull()
    expect(p.parkingChanged).toBe(true)
  })

  it('keeps this device’s prefs when it finished onboarding and the server didn’t', () => {
    const p = reconcile(local(), server({ prefs: { data: prefsToWire(prefs({ onboarded: false })), updatedAt: T(2).toISOString() } }))
    expect(p.prefs).toBeNull()
    expect(p.uploadPrefs).toBe(true)
  })

  it('takes the server’s prefs when both finished onboarding, keeping this device’s live status', () => {
    const live = [{ date: '2026-12-02' }] as never
    const p = reconcile(
      local({ prefs: prefs({ calendarEdits: { live } }) }),
      server({ prefs: { data: prefsToWire(prefs({ driveView: 'map' })), updatedAt: T(2).toISOString() } }),
    )
    expect(p.prefs?.driveView).toBe('map')
    expect(p.prefs?.calendarEdits?.live).toBe(live)
    expect(p.uploadPrefs).toBe(false)
  })

  it('merges history by car id and uploads only the moves the server lacks', () => {
    const p = reconcile(
      local({ history: [move('m1', 1, 5), move('m3', 12, 14)] }),
      server({ history: [wireMove(move('m2', 6, 9)), wireMove(move('m1', 1, 5, true))] }),
    )
    expect(p.history.map((m) => m.id)).toEqual(['m1', 'm2', 'm3'])
    expect(p.history[0].ticket).toBe(true)
    expect(p.uploadMoves.map((m) => m.id)).toEqual(['m3'])
  })

  it('the car parked later wins, and the other becomes a move, not lost', () => {
    const newer = reconcile(local({ car: car('mine', 20) }), server({ car: wire(car('theirs', 10)) }))
    expect(newer.car?.id).toBe('mine')
    expect(newer.uploadCar?.id).toBe('mine')
    // The server retires its own car when this one is saved; here it shows up in history right away.
    expect(newer.history.map((m) => [m.id, m.leftAt])).toEqual([['theirs', T(20)]])
    expect(newer.uploadMoves).toEqual([])

    const older = reconcile(local({ car: car('mine', 5) }), server({ car: wire(car('theirs', 10)) }))
    expect(older.car?.id).toBe('theirs')
    expect(older.uploadCar).toBeNull()
    expect(older.uploadMoves.map((m) => [m.id, m.leftAt, m.ticket])).toEqual([['mine', T(10), false]])
  })
})

describe('later syncs', () => {
  const stamped = { prefsUpdatedAt: T(5).toISOString() }

  it('prefs: the newer updatedAt wins', () => {
    const newerServer = reconcile(
      local(stamped),
      server({ prefs: { data: prefsToWire(prefs({ expandRed: true })), updatedAt: T(6).toISOString() } }),
    )
    expect(newerServer.prefs?.expandRed).toBe(true)
    expect(newerServer.uploadPrefs).toBe(false)

    const newerHere = reconcile(local(stamped), server({ prefs: { data: prefsToWire(prefs()), updatedAt: T(4).toISOString() } }))
    expect(newerHere.prefs).toBeNull()
    expect(newerHere.uploadPrefs).toBe(true)

    const same = reconcile(local(stamped), server({ prefs: { data: prefsToWire(prefs()), updatedAt: T(5).toISOString() } }))
    expect(same.prefs).toBeNull()
    expect(same.uploadPrefs).toBe(false)
  })

  it('the same car: a change made here is uploaded, otherwise the server’s copy wins, keeping this device’s fields', () => {
    const mine = car('c', 1, { alertsOff: true, hasPhoto: true, pushFor: 'k' })
    const theirs = wire(car('c', 1, { alertsOff: false }))
    const dirty = reconcile(local({ ...stamped, car: mine, carDirty: true }), server({ car: theirs }))
    expect(dirty.uploadCar).toBe(mine)
    expect(dirty.car).toBe(mine)

    const clean = reconcile(local({ ...stamped, car: mine }), server({ car: theirs }))
    expect(clean.uploadCar).toBeNull()
    expect(clean.car).toMatchObject({ alertsOff: false, hasPhoto: true, pushFor: 'k' })
  })

  it('a car moved on another device leaves this one too', () => {
    const p = reconcile(local({ ...stamped, car: car('c', 1) }), server({ history: [wireMove(move('c', 1, 8, true))] }))
    expect(p.car).toBeNull()
    expect(p.history.map((m) => [m.id, m.ticket])).toEqual([['c', true]])
    expect(p.uploadCar).toBeNull()
    expect(p.uploadMoves).toEqual([])
  })

  it('a car parked on another device replaces this one, which becomes history', () => {
    const p = reconcile(local({ ...stamped, car: car('old', 1) }), server({ car: wire(car('new', 9)) }))
    expect(p.car?.id).toBe('new')
    expect(p.uploadMoves.map((m) => m.id)).toEqual(['old'])
  })

  it('a move made here while offline is uploaded, and the server’s copy of that car isn’t brought back', () => {
    const left = move('c', 1, 8)
    const p = reconcile(local({ ...stamped, history: [left] }), server({ car: wire(car('c', 1)) }))
    expect(p.car).toBeNull()
    expect(p.uploadMoves).toEqual([left])
    expect(p.parkingChanged).toBe(false)
  })

  it('nothing to do when both sides agree', () => {
    const c = car('c', 10)
    const h = [move('m1', 1, 5)]
    const p = reconcile(
      local({ ...stamped, car: c, history: h }),
      server({ prefs: { data: prefsToWire(prefs()), updatedAt: stamped.prefsUpdatedAt }, car: wire(c), history: [wireMove(h[0])] }),
    )
    expect(p).toMatchObject({ prefs: null, uploadPrefs: false, uploadCar: null, uploadMoves: [], parkingChanged: false })
  })
})

describe('sign photo choice', () => {
  it('stays on each phone', () => {
    expect('signPhotoShare' in prefsToWire(prefs({ signPhotoShare: true }))).toBe(false)
  })
})
