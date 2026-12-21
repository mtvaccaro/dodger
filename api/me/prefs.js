import { MAX_BODY, cleanPrefs, signedIn, time, writePrefs } from '../_lib/account.js'
import { json, readJson } from '../_lib/push.js'

/**
 * Save the whole prefs object, `{ data, updatedAt }`. The newer updatedAt wins: an older write is ignored and the
 * answer carries the server's copy (`saved: false`), for the device to take.
 * @param {Request} req
 */
export async function PUT(req) {
  const s = await signedIn(req)
  if ('res' in s) return s.res
  const b = await readJson(req, MAX_BODY)
  const data = cleanPrefs(b?.data)
  const updatedAt = time(b?.updatedAt)
  if (!data || !updatedAt) return json({ error: 'bad request' }, 400)
  return json(await writePrefs(s.user.id, data, updatedAt))
}
