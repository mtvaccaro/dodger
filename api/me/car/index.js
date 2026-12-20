import { MAX_BODY, cleanCar, signedIn, writeCar } from '../../_lib/account.js'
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
  if (result === 'saved') return json({ car: current })
  return json({ error: result === 'older' ? 'newer car on server' : 'car already left', car: current }, 409)
}
