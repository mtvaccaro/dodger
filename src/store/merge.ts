import type { MoveRecord, ParkedCar } from './parking.ts'
import type { Prefs } from './prefs.ts'

/**
 * Accounts sync, the pure part: how this device's prefs, car and history combine with the server copy, and what to
 * upload. No fetch, no stores, so every case is a plain test (tests/syncMerge.test.ts). Nothing local is dropped
 * unless the server already holds something that replaces it.
 */

/**
 * Car fields that describe this device, not the car: the photo stays here, push and calendar are per device, and the
 * best time to move is worked out by each phone.
 */
export const DEVICE_CAR_FIELDS = ['hasPhoto', 'pushFor', 'calendarFor', 'bestMove'] as const
/** Prefs fields that stay on the device: the live 311 status is fetched by each device. */
type SyncedPrefs = Omit<Prefs, 'calendarEdits' | 'signPhotoShare'> & { calendarEdits: Omit<Prefs['calendarEdits'], 'live'> }

/** What the server sends: dates are ISO strings. */
export type WireCar = Record<string, unknown> & { id: string; parkedAt: string }
export type WireMove = WireCar & { leftAt: string; ticket: boolean | null }
export type ServerCopy = {
  prefs: { data: Record<string, unknown>; updatedAt: string } | null
  car: WireCar | null
  history: WireMove[]
}

export type Local = {
  prefs: Prefs
  car: ParkedCar | null
  history: MoveRecord[]
  /** When this device's prefs last changed; null if never stamped (before the first sign-in). */
  prefsUpdatedAt: string | null
  /** This device changed its current car since the server last confirmed it. */
  carDirty: boolean
}

export type Plan = {
  /** Prefs to take from the server, or null to keep this device's. */
  prefs: Partial<Prefs> | null
  prefsUpdatedAt: string | null
  /** Upload this device's prefs. */
  uploadPrefs: boolean
  car: ParkedCar | null
  history: MoveRecord[]
  /** Upload this as the current car. */
  uploadCar: ParkedCar | null
  /** Moves the server doesn't have, oldest first. */
  uploadMoves: MoveRecord[]
  /** Whether car or history changed on this device. */
  parkingChanged: boolean
}

const DATE_FIELDS = ['parkedAt', 'deadline', 'sweepEnd', 'leftAt'] as const

/** A car or move from the server, with its dates as Dates and this device's own fields kept from `mine`. */
export function fromWire<T extends ParkedCar>(w: WireCar, mine?: Partial<ParkedCar> | null): T {
  const out: Record<string, unknown> = { ...w }
  for (const k of DATE_FIELDS) if (typeof out[k] === 'string') out[k] = new Date(out[k] as string)
  for (const k of DEVICE_CAR_FIELDS) {
    delete out[k]
    if (mine && mine[k] !== undefined) out[k] = mine[k]
  }
  if (out.hasPhoto === undefined) out.hasPhoto = false
  if ('ticket' in out && out.ticket === null) out.ticket = false
  return out as T
}

/** A car or move to send: dates as ISO strings, without this device's own fields. */
export function toWire(c: ParkedCar | MoveRecord): Record<string, unknown> {
  const out: Record<string, unknown> = { ...c }
  for (const k of DEVICE_CAR_FIELDS) delete out[k]
  for (const k of DATE_FIELDS) if (out[k] instanceof Date) out[k] = (out[k] as Date).toISOString()
  return out
}

/** The prefs that sync: everything but the live 311 status and the sign photo choice, which each phone makes. */
export function prefsToWire(p: Prefs): SyncedPrefs {
  const { live: _live, ...edits } = p.calendarEdits
  const { signPhotoShare: _share, ...rest } = p
  return { ...rest, calendarEdits: edits }
}

/** Server prefs on top of this device's, keeping the live status this device fetched. */
function prefsFromWire(data: Record<string, unknown>, mine: Prefs): Partial<Prefs> {
  const { signPhotoShare: _share, ...theirs } = data as Partial<Prefs>
  const edits = { ...(theirs.calendarEdits ?? {}), ...(mine.calendarEdits.live ? { live: mine.calendarEdits.live } : {}) }
  return { ...theirs, calendarEdits: edits }
}

const time = (d: Date | string | null | undefined) => (d == null ? NaN : new Date(d).getTime())

/**
 * Combine this device with the server copy. The same rules hold on the first sign-in and on every later pull:
 * - Prefs: the newer updatedAt wins. On a first sign-in (nothing stamped here), the server copy wins unless this
 *   device finished onboarding and the server's didn't.
 * - History: the union, by car id. Moves only the device has are uploaded.
 * - Current car: the one parked later wins. A car the server already moved to history is history here too. A car
 *   that loses becomes history (left when the winner was parked, no ticket), so no move is lost.
 */
export function reconcile(local: Local, server: ServerCopy): Plan {
  // ---- Prefs
  let prefs: Partial<Prefs> | null = null
  let prefsUpdatedAt = local.prefsUpdatedAt
  let uploadPrefs = false
  const sp = server.prefs
  if (!sp) {
    uploadPrefs = local.prefs.onboarded || local.prefsUpdatedAt !== null
  } else if (local.prefsUpdatedAt === null) {
    const serverOnboarded = sp.data.onboarded === true
    if (local.prefs.onboarded && !serverOnboarded) uploadPrefs = true
    else {
      prefs = prefsFromWire(sp.data, local.prefs)
      prefsUpdatedAt = sp.updatedAt
    }
  } else if (time(sp.updatedAt) > time(local.prefsUpdatedAt)) {
    prefs = prefsFromWire(sp.data, local.prefs)
    prefsUpdatedAt = sp.updatedAt
  } else if (time(sp.updatedAt) < time(local.prefsUpdatedAt)) {
    uploadPrefs = true
  }

  // ---- History: union by id; the server's copy of a move wins, with this device's own fields kept.
  const mineById = new Map(local.history.map((m) => [m.id, m]))
  const serverIds = new Set(server.history.map((m) => m.id))
  const byId = new Map<string, MoveRecord>(local.history.map((m) => [m.id, m]))
  const uploadMoves = local.history.filter((m) => !serverIds.has(m.id))
  for (const w of server.history) {
    const m = mineById.get(w.id)
    // The server retired the car itself (another phone saved a newer one), ticket unknown, before this phone's
    // answer arrived: the answer wins and goes up.
    if (w.ticket === null && m?.ticket === true) {
      byId.set(w.id, { ...fromWire<MoveRecord>(w, m), ticket: true })
      uploadMoves.push(m)
    } else byId.set(w.id, fromWire<MoveRecord>(w, m))
  }

  // ---- Current car
  const mine = local.car
  // A server car this device already moved to history stays history: its upload is in uploadMoves.
  const live = server.car && !mineById.has(server.car.id) ? server.car : null
  const theirs = live ? fromWire<ParkedCar>(live, mine?.id === live.id ? mine : null) : null
  let car: ParkedCar | null = mine
  let uploadCar: ParkedCar | null = null
  const retire = (c: ParkedCar, leftAt: Date, upload: boolean) => {
    if (byId.has(c.id)) return
    const m: MoveRecord = { ...c, leftAt, ticket: false }
    byId.set(c.id, m)
    if (upload) uploadMoves.push(m)
  }
  if (mine && serverIds.has(mine.id)) {
    // Moved on another device: it's history now. The server's current car, if any, takes its place.
    car = theirs
  } else if (!theirs) {
    if (mine) uploadCar = mine
  } else if (!mine) {
    car = theirs
  } else if (mine.id === theirs.id) {
    if (local.carDirty) uploadCar = mine
    else car = theirs
  } else if (time(mine.parkedAt) > time(theirs.parkedAt)) {
    // This device parked later. The server retires its car itself when this one is saved.
    retire(theirs, mine.parkedAt, false)
    uploadCar = mine
  } else {
    retire(mine, theirs.parkedAt, true)
    car = theirs
  }

  const history = [...byId.values()].sort((a, b) => time(a.leftAt) - time(b.leftAt))
  uploadMoves.sort((a, b) => time(a.leftAt) - time(b.leftAt))
  const parkingChanged = !sameParking(local.car, local.history, car, history)
  return { prefs, prefsUpdatedAt, uploadPrefs, car, history, uploadCar, uploadMoves, parkingChanged }
}

function sameParking(c1: ParkedCar | null, h1: MoveRecord[], c2: ParkedCar | null, h2: MoveRecord[]) {
  const key = (c: ParkedCar | null) => (c ? JSON.stringify(toWire(c)) + (c.hasPhoto ? 1 : 0) + (c.pushFor ?? '') : '')
  if (key(c1) !== key(c2) || h1.length !== h2.length) return false
  return h1.every((m, i) => key(m) === key(h2[i]))
}
