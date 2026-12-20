import { deliver, json, notConfigured, verifyQstash, validId } from '../_lib/push.js'
/** QStash calls this at each reminder's time. Signed; replays and stale reminders are no-ops. */
export async function POST(req) {
  const off = notConfigured()
  if (off) return off
  const body = await req.text()
  if (!(await verifyQstash(req, body))) return json({ error: 'bad signature' }, 401)
  const job = JSON.parse(body)
  if (!validId(job.id) || typeof job.version !== 'string' || typeof job.kind !== 'string')
    return json({ error: 'bad job' }, 400)
  const result = await deliver(job)
  // A failed push is answered 500 so QStash retries it; everything else is final.
  return json({ result }, result === 'error' ? 500 : 200)
}
