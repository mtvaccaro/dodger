import { getStatus } from '../_lib/asp.js'
import { answer, cacheControl, renderPage } from '../_lib/aspPage.js'
import { cleanBorough } from '../_lib/boroughs.js'
/**
 * The public ASP status page, served at /asp/ through a rewrite in vercel.json (api/_lib/aspPage.js has the logic).
 * Reads 311's live status from Redis; when Redis is down, slow or not configured, it answers from NYC DOT's calendar
 * and says so on the page. It answers for Brooklyn, or the borough in `?borough=` (api/_lib/boroughs.js).
 */
export async function GET(req) {
  const now = Date.now()
  const borough = cleanBorough(new URL(req?.url ?? '/', 'https://dodger.nyc').searchParams.get('borough')) ?? undefined
  const status = await liveStatus()
  const html = renderPage(answer({ now, status, borough }))
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cacheControl(now) },
  })
}

/** The stored 311 status, or null if Redis doesn't answer within 1.5 seconds. */
async function liveStatus() {
  if (!(process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL)) return null
  let timer
  const timeout = new Promise((resolve) => (timer = setTimeout(() => resolve(null), 1500)))
  try {
    return await Promise.race([getStatus().catch(() => null), timeout])
  } finally {
    clearTimeout(timer)
  }
}
