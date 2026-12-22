// Records the landing page's drive clips from the dev server (`npm run dev` must be running):
//   node scripts/dev/filmDrive.mjs [name ...]
// Every clip is the same drive: the app plans from the same parked spot at the same moment, then a scripted GPS drives
// the route at city speed. Time is faked and stepped one frame at a time, so the clips play at a smooth 30 fps however
// slowly the software renderer draws them. Clips land in site/media/.
// Env: BASE (the dev server's /app/ URL), OUT (another folder, for trying a change), CLIP_SECONDS, PREROLL, LIFT,
// LOG=1 (print the block and its side cards each second).
import { spawn } from 'node:child_process'
import { mkdirSync, unlinkSync } from 'node:fs'
import { chromium } from '@playwright/test'

const BASE = process.env.BASE ?? 'http://localhost:5173/app/'
const OUT = process.env.OUT ?? new URL('../../site/media/', import.meta.url).pathname
const HOME = [-73.9812, 40.6748]
/** Parked mid-block on Carroll Street between 6th and 7th Avenues. */
const START = [-73.9797023, 40.67450665]
/** A Tuesday afternoon in December; the sky and weather come from each clip's settings. */
const NOW = new Date('2026-12-22T15:30:00-05:00')
const FPS = 30
const SECONDS = Number(process.env.CLIP_SECONDS ?? 12)
const CRUISE = 7.5 // m/s, about 17 mph
const LOG = !!process.env.LOG

const CLIPS = {
  // The landing page's clips roll on blocks where both sides have sweep signs on file, so the side cards compare two
  // real sides (LOG=1 prints them along the drive). The map and `snow` roll 93 s in, on Whitwell Place: 17 hours on the
  // left, 16 days on the right. Each blends its last half second into its first, so the loop has no seam.
  map: { view: 'map', q: '', preroll: 93, seam: 0.5 },
  // A long map drive for picking stills (the landing page's screenshots); not used on the site.
  scout: { view: 'map', q: '' },
  day: { view: '3d', q: 'sky=day&weather=clear&holiday=off' },
  // The hero: the street full screen, later in the drive than `snow` so the two don't open on the same shot: Carroll
  // Street, both sides legal. The page crops its bottom (to 500/852 on desktop, 584/1150 on phones), so the car is lifted
  // into view.
  dusk: {
    view: '3d',
    q: 'sky=dusk&weather=clear&holiday=off',
    preroll: 112,
    seam: 0.5,
    lift: Number(process.env.LIFT ?? 72),
  },
  rain: { view: '3d', q: 'sky=night&weather=rain&holiday=off' },
  // The 3D half of the landing page's 3D | Map switch: the same stretch of the same drive as `map`, frame for frame, so
  // the switch can keep the play position. It keeps the drive drawer and its side cards, as the app shows them.
  snow: { view: '3d', q: 'sky=dusk&weather=snow&holiday=winter', drawer: true, preroll: 93, seam: 0.5 },
}

async function film(browser, name) {
  const clip = CLIPS[name]
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1.5,
    hasTouch: true,
    permissions: ['geolocation'],
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.error(`${name} page error:`, e.message))
  page.on('console', (m) => m.type() === 'error' && console.error(`${name} console:`, m.text().slice(0, 300)))
  await page.addInitScript(
    ({ home, view }) => {
      localStorage.setItem(
        'dodger.prefs',
        JSON.stringify({
          state: {
            onboarded: true,
            home,
            zones: { green: 5, yellow: 9, red: 14 },
            paintedCells: null,
            calendarEdits: {},
            expandRed: false,
            alerts: { nightBefore: true, soon: true, now: true },
            driveView: view,
          },
          version: 2,
        }),
      )
      // Location already allowed, so the location ask stays closed.
      localStorage.setItem('dodger.geo', 'granted')
      // The dev GPS relay would take over geolocation; without EventSource it stands aside.
      window.EventSource = undefined
      window.__fix = null
      const pos = () => ({
        coords: {
          longitude: window.__fix[0],
          latitude: window.__fix[1],
          accuracy: 5,
          heading: null,
          speed: null,
          altitude: null,
          altitudeAccuracy: null,
        },
        timestamp: Date.now(),
      })
      const geo = navigator.geolocation
      geo.getCurrentPosition = (ok, err) =>
        setTimeout(() => (window.__fix ? ok(pos()) : err?.({ code: 2, message: 'no fix' })), 10)
      geo.watchPosition = (ok) => setInterval(() => window.__fix && ok(pos()), 1000 / 30)
      geo.clearWatch = (id) => clearInterval(id)
    },
    { home: HOME, view: clip.view },
  )
  await page.clock.install({ time: NOW })
  // ?plan= makes HOME home and plans straight from there, the way the dev server's route preview does.
  // ?film takes the drive drawer off the 3D street; clips with `drawer` keep it, side cards and all, as the app shows it.
  const film = clip.drawer ? '' : 'film&'
  await page.goto(`${BASE}?${film}plan=${HOME[1]},${HOME[0]}&${clip.q}`)
  await page.evaluate((s) => (window.__fix = s), START)
  if (clip.lift) {
    // Draws the street `lift` px higher, so the car sits higher in the frame. The strip it leaves at the bottom is below
    // where the page crops the clip; the turn card stays where the app puts it.
    await page.addStyleTag({ content: `.app.film3d .d3-canvas{transform:translateY(-${clip.lift}px)}` })
  }

  // Fake time only moves when stepped; real time lets fetches and the planner's worker finish.
  const step = async (ms) => {
    await page.clock.runFor(ms)
    await page.waitForTimeout(15)
  }
  const until = async (what, fn, arg) => {
    for (let i = 0; i < 2000; i++) {
      if (await page.evaluate(fn, arg)) return
      await step(50)
    }
    const why = await page.evaluate(() => ({
      status: document.querySelector('.d3-status')?.textContent ?? null,
      d3: !!window.__drive3d,
      text: document.body.innerText.slice(0, 300),
    }))
    throw new Error(`${name}: timed out waiting for ${what}: ${JSON.stringify(why)}`)
  }
  const click = (sel, text) =>
    page.evaluate(
      ([sel, text]) => [...document.querySelectorAll(sel)].find((b) => !text || b.innerText.trim() === text)?.click(),
      [sel, text],
    )

  await until('reveal', () => !!document.querySelector('.reveal') || !!window.__route)
  // ?plan= clears the query once it plans; put the clip's sky and weather back before the drive view reads them.
  await page.evaluate(([film, q]) => history.replaceState(null, '', `${location.pathname}?${film}${q}`), [film, clip.q])
  if (await page.evaluate(() => !!document.querySelector('.reveal'))) {
    await click('.reveal')
    await until('review', () => !!document.querySelector('.reveal.review'))
    await click('button', 'Start driving')
  }
  await until('drive', () => !document.querySelector('.reveal') && !!window.__route)
  if (clip.view === '3d') await until('3D', () => !!window.__drive3d && !document.querySelector('.d3-status'))
  // Let the map tiles or the street settle before rolling.
  for (let i = 0; i < 40; i++) await step(50)

  // The scripted drive: from the parked spot along the route, easing up to cruising speed.
  await page.evaluate((start) => {
    const line = window.__route
    const R = 6371000
    const d = (a, b) => {
      const k = Math.PI / 180
      const x = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * k)
      const y = (b[1] - a[1]) * k
      return Math.hypot(x, y) * R
    }
    const cum = [0]
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + d(line[i - 1], line[i]))
    // Start where the parked spot falls on the line.
    let best = { off: Infinity, m: 0 }
    for (let i = 1; i < line.length; i++) {
      const L = cum[i] - cum[i - 1] || 1
      for (let t = 0; t <= 1; t += 0.02) {
        const p = [
          line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t,
          line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t,
        ]
        const off = d(p, start)
        if (off < best.off) best = { off, m: cum[i - 1] + L * t }
      }
    }
    window.__drive = { line, cum, m: best.m, v: 0 }
  }, START)
  const advance = (dt, cruise) =>
    page.evaluate(
      ([dt, cruise]) => {
        const s = window.__drive
        s.v += (cruise - s.v) * (1 - Math.exp(-dt * 0.9))
        s.m = Math.min(s.cum.at(-1), s.m + s.v * dt)
        let i = s.cum.findIndex((c) => c >= s.m)
        if (i < 1) i = 1
        const t = (s.m - s.cum[i - 1]) / (s.cum[i] - s.cum[i - 1] || 1)
        window.__fix = [
          s.line[i - 1][0] + (s.line[i][0] - s.line[i - 1][0]) * t,
          s.line[i - 1][1] + (s.line[i][1] - s.line[i - 1][1]) * t,
        ]
      },
      [dt, cruise],
    )

  mkdirSync(OUT, { recursive: true })
  const ff = spawn(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(FPS),
      '-i',
      '-',
      '-vf',
      'scale=584:-2',
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '27',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-an',
      clip.seam ? `${OUT}drive-${name}.raw.mp4` : `${OUT}drive-${name}.mp4`,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const frames = FPS * (SECONDS + (clip.seam ?? 0))
  const preroll = Number(process.env.PREROLL ?? clip.preroll ?? 0)
  for (let f = 0; f < FPS * preroll; f++) {
    await advance(1 / FPS, CRUISE)
    await page.clock.runFor(1000 / FPS)
    if (f % 30 === 0) await page.waitForTimeout(15)
  }
  // Tiles for where the pre-roll ended load in real time; let them in before the first recorded frame.
  if (preroll) for (let i = 0; i < 30; i++) await page.waitForTimeout(50)
  const cdp = await ctx.newCDPSession(page)
  for (let f = 0; f < frames; f++) {
    await advance(1 / FPS, CRUISE)
    await page.clock.runFor(1000 / FPS)
    if (LOG && f % FPS === 0) {
      // What the drawer says each second: the block and both side cards, for picking where a clip should roll.
      const at = await page.evaluate(() =>
        [
          document.querySelector('.drive-block h2')?.textContent,
          ...[...document.querySelectorAll('.side-card')].map((c) => c.getAttribute('aria-label')),
        ].join(' | '),
      )
      console.log(`${name} ${(preroll + f / FPS).toFixed(0)}s ${at}`)
    }
    // Straight from the compositor: Playwright's screenshot waits on animation frames, which the fake clock holds.
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 })
    const shot = Buffer.from(data, 'base64')
    if (!ff.stdin.write(shot)) await new Promise((r) => ff.stdin.once('drain', r))
    if (f % 30 === 0) process.stdout.write(`${name} ${f}/${frames} ${new Date().toISOString().slice(11, 19)}\n`)
  }
  ff.stdin.end()
  await new Promise((r) => ff.on('close', r))
  if (clip.seam) {
    // Loop crossfade: play from `seam` to the end, fading the last `seam` seconds into the first, so the final frame is
    // the one the clip opens on.
    const x = clip.seam
    const graph = `[0]split[a][b];[a]trim=start=${x},setpts=PTS-STARTPTS[body];[b]trim=end=${x},setpts=PTS-STARTPTS[head];[body][head]xfade=transition=fade:duration=${x}:offset=${SECONDS - x}`
    const raw = `${OUT}drive-${name}.raw.mp4`
    await new Promise((r) =>
      spawn(
        'ffmpeg',
        [
          '-y',
          '-loglevel',
          'error',
          '-i',
          raw,
          '-filter_complex',
          graph,
          '-c:v',
          'libx264',
          '-preset',
          'slow',
          '-crf',
          '27',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          '-an',
          `${OUT}drive-${name}.mp4`,
        ],
        {
          stdio: 'inherit',
        },
      ).on('close', r),
    )
    unlinkSync(raw)
  }
  // The first frame, for the poster.
  await new Promise((r) =>
    spawn(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        `${OUT}drive-${name}.mp4`,
        '-frames:v',
        '1',
        '-q:v',
        '4',
        `${OUT}drive-${name}.jpg`,
      ],
      {
        stdio: 'inherit',
      },
    ).on('close', r),
  )
  await ctx.close()
  console.log(`${name}: site/media/drive-${name}.mp4`)
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CLIPS).filter((n) => n !== 'scout')
// Installed Chrome in its new headless mode draws on the real GPU; the bundled headless shell falls back to a software
// renderer that takes minutes a frame on the 3D street.
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'],
})
for (const n of names) await film(browser, n)
await browser.close()
