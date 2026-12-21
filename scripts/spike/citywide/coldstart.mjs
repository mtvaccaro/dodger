// Cold and warm start of the production build for a returning user, under CPU and network throttling.
// Starts `vite preview` on dist/ (run `npm run build` first). node scripts/spike/citywide/coldstart.mjs
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
const PORT = 4791
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))
const profiles = [
  { name: 'mid-range Android on 4G', cpu: 4, down: 9_000_000 / 8, up: 1_500_000 / 8, rtt: 85 },
  { name: 'slow phone on slow 4G', cpu: 6, down: 1_600_000 / 8, up: 750_000 / 8, rtt: 150 },
]
const prefs = JSON.stringify({ state: { onboarded: true, welcomed: true, home: [-73.9795, 40.6748], zones: { green: 5, yellow: 9, red: 14 }, calendarEdits: {}, expandRed: false }, version: 2 })
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const pr of profiles) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await ctx.addInitScript((p) => localStorage.setItem('dodger.prefs', p), prefs)
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: pr.rtt, downloadThroughput: pr.down, uploadThroughput: pr.up })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: pr.cpu })
    let bytes = 0
    const own = { n: 0 }
    cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength))
    for (const run of ['cold', 'warm']) {
      bytes = 0
      const t0 = Date.now()
      if (run === 'cold') await page.goto(`http://localhost:${PORT}/app/`)
      else await page.reload()
      await page.getByRole('button', { name: 'Find a spot' }).waitFor({ timeout: 120_000 })
      const ui = Date.now() - t0
      await page.waitForLoadState('networkidle', { timeout: 120_000 }).catch(() => {})
      const idle = Date.now() - t0
      console.log(`${pr.name} (cpu x${pr.cpu}), ${run}: Find a spot shown ${ui} ms, network idle (map tiles in) ${idle} ms, ${(bytes / 1e6).toFixed(2)} MB over the wire`)
      if (run === 'cold') await page.evaluate(() => navigator.serviceWorker.ready).catch(() => {})
      await page.waitForTimeout(3000)
      own.n++
    }
    await ctx.close()
  }
} finally {
  await browser.close()
  server.kill()
}
