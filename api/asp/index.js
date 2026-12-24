import { getStatus } from '../_lib/asp.js'
import { cleanBorough, suspendedIn } from '../_lib/boroughs.js'
import { json } from '../_lib/push.js'
/**
 * The live ASP status the app layers over its bundled calendar: the days among today and the next two that are
 * suspended in one borough (`?borough=queens`; Brooklyn when left out, as older apps do), from 311
 * (api/_lib/asp.js). Cached at the edge for 5 minutes, per borough; polls run every 30.
 */
export async function GET(req) {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
  if (!redisUrl) return json({ error: 'not configured' }, 503)
  const borough = cleanBorough(new URL(req?.url ?? '/', 'https://dodger.nyc').searchParams.get('borough'))
  if (!borough) return json({ error: 'unknown borough' }, 400)
  const s = await getStatus().catch(() => null)
  const body = {
    checkedAt: s?.checkedAt ?? null,
    borough,
    suspended: Object.values(s?.days ?? {})
      .filter((d) => suspendedIn(d, borough))
      .map((d) => ({ date: d.date, reason: d.reason })),
  }
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=300' },
  })
}
