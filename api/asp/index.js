import { getStatus } from '../_lib/asp.js'
import { json } from '../_lib/push.js'
/**
 * The live ASP status the app layers over its bundled calendar: the suspended days among today and the next two,
 * from 311 (api/_lib/asp.js). Cached at the edge for 5 minutes; polls run every 30.
 */
export async function GET() {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
  if (!redisUrl) return json({ error: 'not configured' }, 503)
  const s = await getStatus().catch(() => null)
  const body = {
    checkedAt: s?.checkedAt ?? null,
    suspended: Object.values(s?.days ?? {})
      .filter((d) => d.suspended)
      .map((d) => ({ date: d.date, reason: d.reason })),
  }
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=300' },
  })
}
