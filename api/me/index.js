import { deleteAccount, readAll, signedIn, time } from '../_lib/account.js'
import { json, readJson, validId } from '../_lib/push.js'

/**
 * The signed-in user's server copy: `{ user, prefs, car, history, nextBefore }`. History is newest first, one page
 * at a time: pass `?before=<nextBefore>` for the next.
 * @param {Request} req
 */
export async function GET(req) {
  const s = await signedIn(req)
  if ('res' in s) return s.res
  const q = new URL(req.url).searchParams
  const before = q.get('before')
  if (before !== null && !time(before)) return json({ error: 'bad request' }, 400)
  const { id, email, createdAt } = s.user
  return json({ user: { id, email, createdAt }, ...(await readAll(id, { before: before && time(before) })) })
}

/**
 * Delete the account and everything the server keeps for it, including this device's reminders (send `deviceId`).
 * Can't be undone.
 * @param {Request} req
 */
export async function DELETE(req) {
  const s = await signedIn(req, { allowDeleted: true })
  if ('res' in s) return s.res
  const b = (await readJson(req, 2000)) ?? {}
  const deviceIds = validId(b.deviceId) ? [b.deviceId] : []
  const { devices } = await deleteAccount(s.user.id, deviceIds)
  return json({ deleted: true, devices })
}
