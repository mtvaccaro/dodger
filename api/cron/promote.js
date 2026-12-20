import { json, notConfigured, promoteDue } from '../_lib/push.js'
/**
 * Daily (vercel.json). QStash's free plan delays a message at most 7 days, so reminders further out wait in Redis;
 * this hands them over once they're within reach. Hobby cron runs once a day, somewhere within the scheduled hour.
 */
export async function GET(req) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}` || !process.env.CRON_SECRET)
    return json({ error: 'unauthorized' }, 401)
  const off = notConfigured()
  if (off) return off
  return json(await promoteDue())
}
