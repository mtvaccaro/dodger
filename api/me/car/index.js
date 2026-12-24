import { MAX_BODY, cleanCar, clearStaleReminders, signedIn, writeCar } from '../../_lib/account.js'
import { json, readJson } from '../../_lib/push.js'

/**
 * Save the current car, `{ car }`: a new one, or changes to the same one. A car parked earlier than the server's
 * current car answers 409 with the server's car, which wins; one already moved to history answers 409 too.
 * @param {Request} req
 */
export async function PUT(req) {
  const s = await signedIn(req)
  if ('res' in s) return s.res
  const b = await readJson(req, MAX_BODY)
  const car = cleanCar(b?.car)
  if (!car) return json({ error: 'bad request' }, 400)
  const { result, car: current } = await writeCar(s.user.id, car)
  if (result === 'saved') {
    // A new car replaces the old one everywhere: other phones' reminders for an earlier car stop, and so do reminders
    // for this car on a block it was corrected away from.
    await clearStaleReminders(s.user.id, {
      keep: car.id,
      faceId: typeof car.faceId === 'string' ? car.faceId : undefined,
    })
    return json({ car: current })
  }
  return json({ error: result === 'older' ? 'newer car on server' : 'car already left', car: current }, 409)
}
