import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import { addDays, answer, nyDate, renderPage } from '../../api/_lib/aspPage.js'
import { BOROUGHS, cleanBorough } from '../../api/_lib/boroughs.js'

/**
 * Serves the public ASP status page (api/asp/page.js, at /asp/ on Vercel) from the dev and preview servers, with the
 * site files it loads. No Redis here, so it answers from the calendar unless `?asp=` fakes 311's live status:
 * `today` or `tomorrow` (a snow day), `queens` (snow in Queens only, today), `clear` (311 checked, nothing called
 * off). `?borough=` answers for another borough, as on Vercel. Never in a build.
 */
export function aspPage(): Plugin {
  const SITE_FILES = /^\/(curb\/curb\.css|wordmark\.svg|favicon\.(ico|svg)|apple-touch-icon\.png|mp\.js|og-image\.png)$/
  const TYPES: Record<string, string> = { css: 'text/css', svg: 'image/svg+xml', ico: 'image/x-icon', png: 'image/png', js: 'text/javascript' }
  const handle: Connect.NextHandleFunction = async (req: IncomingMessage, res: ServerResponse, next) => {
    const url = new URL(req.url ?? '/', 'http://x')
    if (SITE_FILES.test(url.pathname)) {
      try {
        const body = await readFile(new URL(`../../site${url.pathname}`, import.meta.url))
        res.writeHead(200, { 'Content-Type': TYPES[url.pathname.split('.').pop()!] ?? 'application/octet-stream' })
        return res.end(body)
      } catch {
        return next()
      }
    }
    if (url.pathname !== '/asp' && url.pathname !== '/asp/') return next()
    const now = Date.now()
    const today = nyDate(now)
    const fake = url.searchParams.get('asp')
    const snow = (date: string, boroughs: string[] = BOROUGHS) => ({
      date,
      suspended: true,
      boroughs,
      reason: 'snow',
      name: '',
      message: '',
    })
    const clear = (date: string) => ({ date, suspended: false, boroughs: [], reason: '', name: '', message: '' })
    const borough = cleanBorough(url.searchParams.get('borough')) ?? undefined
    const days = [0, 1, 2].map((n) => addDays(today, n))
    const status = fake
      ? {
          checkedAt: new Date(now - 12 * 60_000).toISOString(),
          days: Object.fromEntries(
            days.map((d, i) => [
              d,
              fake === 'queens' && i === 0
                ? snow(d, ['queens'])
                : (fake === 'today' && i === 0) || (fake === 'tomorrow' && i === 1)
                  ? snow(d)
                  : clear(d),
            ]),
          ),
        }
      : null
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(renderPage(answer({ now, status, borough })))
  }
  return {
    name: 'dodger-asp-page',
    configureServer: (server) => void server.middlewares.use(handle),
    configurePreviewServer: (server) => void server.middlewares.use(handle),
  }
}
