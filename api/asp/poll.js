import { claimSlot, pollAsp, scheduleNext } from '../_lib/asp.js'
import { json, notConfigured, verifyQstash } from '../_lib/push.js'
/**
 * Check 311 for ASP suspensions and queue the next check. QStash calls POST every 30 minutes (a chain: each run
 * queues the next); the daily cron calls GET, which runs a check and restarts the chain if it broke.
 */
export async function POST(req) {
  const off = notConfigured()
  if (off) return off
  const body = await req.text()
  if (!(await verifyQstash(req, body))) return json({ error: 'bad signature' }, 401)
  const slot = Number(JSON.parse(body).slot)
  if (!Number.isFinite(slot)) return json({ error: 'bad slot' }, 400)
  // Another message already ran this slot: stop here, so a doubled chain goes back to one.
  if (!(await claimSlot(slot))) return json({ result: 'duplicate' })
  return run()
}

export async function GET(req) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}` || !process.env.CRON_SECRET)
    return json({ error: 'unauthorized' }, 401)
  const off = notConfigured()
  if (off) return off
  return run()
}

async function run() {
  try {
    return json(await pollAsp())
  } finally {
    // Whatever 311 did, keep checking.
    await scheduleNext().catch((e) => console.error('asp: next poll not queued', e.message))
  }
}
