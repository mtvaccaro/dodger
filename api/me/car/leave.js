import { MAX_BODY, cleanCar, clearStaleReminders, leaveCar, signedIn, time } from '../../_lib/account.js'
import { json, readJson } from '../../_lib/push.js'

/**
 * Move a car to history: `{ id, leftAt?, ticket, car? }`. leftAt defaults to now. Repeating it is fine. With `car`,
 * a car the server never had goes straight into history, so a device can upload its past moves.
 * @param {Request} req
 */
export async function POST(req) {
  const s = await signedIn(req)
  if ('res' in s) return s.res
  const b = await readJson(req, MAX_BODY)
  const id = typeof b?.id === 'string' && /^[\w-]{1,40}$/.test(b.id) ? b.id : null
  const leftAt = b?.leftAt === undefined ? new Date().toISOString() : time(b.leftAt)
  const car = b?.car === undefined ? undefined : cleanCar(b.car)
  if (!id || !leftAt || typeof b.ticket !== 'boolean' || car === null || (car && car.id !== id))
    return json({ error: 'bad request' }, 400)
  const result = await leaveCar(s.user.id, id, leftAt, b.ticket, car)
  if (result === 'missing') return json({ error: 'no such car' }, 404)
  // Moved on this phone: the other phones' reminders for it stop now, not when they next open Dodger.
  if (result === 'left') await clearStaleReminders(s.user.id, { left: id })
  return json({ result })
}
