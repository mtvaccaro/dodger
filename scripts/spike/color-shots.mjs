// Color-system spike: screenshot the landing page and the app at iPhone size, before and with each proposed palette
// injected as a CSS override. Nothing in site/ or src/ changes; the override is added to the page at load.
//
//   node scripts/spike/color-shots.mjs <outDir> [appOrigin]
//
// The site is served from site/ through Playwright's router (no server needed). The app needs the dev server
// (`npm run dev`), at appOrigin (default http://localhost:5173).
import { chromium, devices } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = process.argv[2] ?? 'shots'
const appOrigin = process.argv[3] ?? 'http://localhost:5173'
const overrides = join(root, 'docs', 'spikes', 'color-system')
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' }

const variants = (process.env.VARIANTS ?? 'before,a,b,c').split(',')
await mkdir(out, { recursive: true })
const browser = await chromium.launch()

for (const v of variants) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' })
  await ctx.route('https://dodger.test/**', async (route) => {
    let p = new URL(route.request().url()).pathname
    if (p.endsWith('/')) p += 'index.html'
    try {
      const body = await readFile(join(root, 'site', p))
      await route.fulfill({ body, contentType: TYPES[extname(p)] ?? 'application/octet-stream' })
    } catch {
      await route.fulfill({ status: 404, body: '' })
    }
  })
  const css = v === 'before' ? null : await readFile(join(overrides, `direction-${v}.css`), 'utf8')
  if (v !== 'before') {
    const swap = JSON.parse(await readFile(join(overrides, `colors-${v}.json`), 'utf8'))
    await ctx.route(new RegExp('/src/ui/(colors|RouteIntro|ParkedCard)\\.tsx?'), async (route) => {
      const res = await route.fetch()
      let body = await res.text()
      for (const [from, to] of Object.entries(swap)) body = body.split(from).join(to)
      await route.fulfill({ response: res, body })
    })
  }
  const page = await ctx.newPage()
  await page.emulateMedia({ reducedMotion: 'reduce' })

  // Landing page: hero, then the section after it.
  await page.goto('https://dodger.test/', { waitUntil: 'load' })
  if (css) await page.addStyleTag({ content: css })
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(out, `site-hero-${v}.png`) })
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 1.0))
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(out, `site-2-${v}.png`) })
  await page.screenshot({ path: join(out, `site-full-${v}.png`), fullPage: true })

  // App: parked Home, then the route card (Find a spot, then the reveal's route card).
  try {
    await page.goto(appOrigin + '/app/?parked=calm', { waitUntil: 'load' })
    if (css) await page.addStyleTag({ content: css })
    await page.waitForTimeout(4000)
    await page.screenshot({ path: join(out, `app-home-${v}.png`) })
    const find = page.getByRole('button', { name: /find a spot/i }).first()
    if (await find.count()) {
      await find.click()
      await page.waitForTimeout(2000)
      await page.screenshot({ path: join(out, `app-intro-${v}.png`) })
      const show = page.getByRole('button', { name: /show my route/i }).first()
      if (await show.count()) { await show.click(); await page.waitForTimeout(1500) }
      const car = page.getByRole('button', { name: /start from my parked car/i }).first()
      if (await car.count()) await car.click()
      await page.waitForTimeout(13000)
      await page.screenshot({ path: join(out, `app-route-${v}.png`) })
    } else console.error('no Find a spot button', v)
  } catch (e) {
    console.error('app', v, e.message)
  }
  await ctx.close()
}
await browser.close()
console.log('done', out)
