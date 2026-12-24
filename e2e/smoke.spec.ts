import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { GET as icsHandler } from '../api/ics.js'
import { WRONG_TURN_FROM, WRONG_TURN_HOME, WRONG_TURN_TO } from './wrongTurn.ts'

/**
 * Reminders depend on the time: a spot saved during its own sweep has none left to set. Every test runs at a fixed
 * time so it passes the same whenever it runs: a Tuesday morning, two sweeps of the GPS block (President St) still
 * ahead. A test can set another time with a `clock` annotation.
 */
test.beforeEach(async ({ page }, info) => {
  const at = info.annotations.find((a) => a.type === 'clock')?.description ?? '2027-01-05T08:00:00-05:00'
  await page.clock.install({ time: new Date(at) })
})

/**
 * Save spot takes only a GPS reading made in the last few seconds (DODGER-218), and the browser's emulated position
 * keeps the time it was set. So set it just before the tap and again once the GPS watch is open, the way a phone
 * hands in a new reading, then tap.
 */
async function tapWithFreshFix(page: Page, button: string | RegExp, at = { longitude: -73.9787, latitude: 40.6752 }) {
  await page.context().setGeolocation(at)
  await page.getByRole('button', { name: button }).click()
  await page.context().setGeolocation(at)
}

test('onboard, plan a sweep, park, export reminders, move, see stats', async ({ page }) => {
  await page.goto('/app/')
  // The first run says what Dodger does before it asks for anything.
  await expect(page.getByRole('heading', { name: 'Move your car less often' })).toBeVisible()
  await page.getByRole('button', { name: 'Get started' }).click()
  // iPhone in the browser gets the Add to Home Screen guide next; this test carries on in the browser.
  await expect(page.getByRole('heading', { name: 'Put Dodger on your Home Screen' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue in browser' }).click()
  // Car first; home waits. Not parked: straight to the app.
  await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
  await page.getByRole('button', { name: 'I’m not parked right now' }).click()
  await expect(page.getByRole('heading', { name: 'No spot saved' })).toBeVisible()

  // The first Find a spot goes straight to setting home and walk distance, on one screen.
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await expect(page.getByRole('heading', { name: 'Where’s home?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Plan my route' })).toBeDisabled()
  // Drop the home pin in the middle of the map; the walk question appears with it.
  const map = page.locator('.fr-setup .map')
  const box = (await map.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3)
  const walk = page.getByRole('radiogroup', { name: 'How long a walk home is OK?' })
  await expect(walk.getByRole('radio', { name: '5 min', exact: true })).toHaveAttribute('aria-checked', 'true')
  await walk.getByRole('radio', { name: '10 min' }).click()
  await expect(walk.getByRole('radio', { name: '10 min' })).toHaveAttribute('aria-checked', 'true')
  // Adjust rings keeps the ring editor; each handle also takes the arrow keys.
  await page.getByRole('button', { name: 'Adjust the walk rings on the map' }).click()
  const green = page.getByRole('slider', { name: 'Green walk' })
  await expect(green).toHaveAttribute('aria-valuenow', '10')
  await green.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(green).toHaveAttribute('aria-valuenow', '9')
  await page.getByRole('button', { name: 'Done' }).click()
  // Rings sized by hand: no walk answer picked, and they're kept.
  await expect(page.getByText('Your rings: 9, 14 and 19 min.')).toBeVisible()
  await walk.getByRole('radio', { name: '5 min', exact: true }).click()

  // Plan a Max Runway sweep from the simulated GPS position, then step through it. The first build explains each step.
  await page.getByRole('button', { name: 'Plan my route' }).click()
  // Each step shows for a second or two once the plan is in; look for any of them, so a slow poll can't miss the one.
  await expect(
    page.getByText(/^(Reading every parking sign|Finding blocks nearby|Crossing off blocks in red|Ranking the rest in green|Best blocks first)$/).first(),
  ).toBeVisible()
  await startDrive(page)
  await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
  // Drives open in 3D; the drawer's button brings the map back.
  await page.getByRole('button', { name: 'Switch to map' }).click()
  // The whole drive, on and off.
  await page.getByRole('button', { name: 'Full route' }).click()
  await expect(page.getByRole('button', { name: 'Full route' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Full route' }).click()
  await expect(page.getByRole('button', { name: 'Full route' })).toHaveAttribute('aria-pressed', 'false')

  // Park where GPS says the car is.
  await page.getByRole('button', { name: 'Parked here' }).click()
  await expect(page.getByRole('button', { name: 'Save spot' })).toBeVisible()
  // GPS can't tell the two sides of a street apart, so saving waits for the driver to say which.
  await expect(page.getByRole('button', { name: 'Save spot' })).toBeDisabled()
  await page.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
  await page.getByRole('button', { name: 'Save spot' }).click()
  // The reminders ask comes first, once. Push can't work here (Playwright's iPhone 13 reports iOS 15, and it's in the
  // browser), so it says so and offers the calendar.
  const ask = page.getByRole('dialog', { name: 'Add your move time to your calendar' })
  await expect(ask).toBeVisible()
  await expect(ask.getByText(/Reminders need iOS 16\.4|iPhone only sends reminders/)).toBeVisible()
  await ask.getByRole('button', { name: 'Not now' }).click()
  // The phone never moved onto the route (its GPS stays put here), so there's no Victory Lap: a lap only replays a
  // drive that was followed.
  await expect(page.getByRole('dialog', { name: 'Victory Lap' })).toBeHidden()
  // Then a toast that goes away by itself, and Home, which says nothing will remind you yet.
  await expect(page.getByRole('status')).toContainText('Reminders off')
  await expect(page.getByRole('button', { name: /Reminders off\. Manage reminders/ })).toBeVisible()
  // Home leads with the move time; the car's card holds Find a spot and Moved the car.
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await expect(page.locator('.move-hero')).toContainText(/Good until|Good for|Move in|Move now/)
  await expect(page.getByRole('button', { name: 'Find a spot' })).toBeVisible()
  // The spot opens on the full map, and Back returns to Home.
  await page.locator('.spot-card-main').click()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()

  // After the first route, Find a spot goes straight to a drive; Options in the drive changes the choices and plans
  // again.
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await startDrive(page)
  await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
  await page.getByLabel('Route options').click()
  await page.getByRole('radio', { name: /Close to home/ }).click()
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await startDrive(page)
  await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'End drive' }).click()

  // Reminders: on iPhone the calendar opens a served .ics (api/ics.js), one alerting event per remaining stage.
  await page.getByRole('button', { name: /Manage reminders/ }).click()
  await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible()
  const calendar = page.getByRole('button', { name: 'Add to calendar' })
  if (await calendar.isEnabled()) {
    // vite preview has no API: answer the request with the real handler's output, without leaving the page.
    let ics = ''
    await page.route('**/api/ics?**', async (route) => {
      ics = await (await icsHandler(new Request(route.request().url()))).text()
      await route.fulfill({ status: 204 })
    })
    await calendar.click()
    await expect.poll(() => ics).toContain('BEGIN:VCALENDAR')
    expect(ics.match(/BEGIN:VALARM/g)?.length).toBeGreaterThanOrEqual(1)
    await expect(page.getByRole('button', { name: 'In your calendar' }).first()).toBeVisible()
  }
  await page.getByRole('button', { name: 'Done' }).click()
  // The You tab reaches Reminders too, as a page of its own.
  const tabs = page.getByRole('navigation', { name: 'Main' })
  await tabs.getByRole('button', { name: 'You' }).click()
  await expect(page.getByRole('heading', { name: 'You' })).toBeVisible()
  await page.getByRole('button', { name: /^Reminders/ }).click()
  await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('heading', { name: 'You' })).toBeVisible()
  await tabs.getByRole('button', { name: 'Stats' }).click()
  await expect(page.getByRole('heading', { name: 'Your parking record' })).toBeVisible()
  // Parked once, never moved: the live stay, not a page of dashes.
  await expect(page.getByRole('region', { name: 'This stay' })).toContainText('parked so far')
  await expect(page.getByText('—')).toHaveCount(0)
  await tabs.getByRole('button', { name: 'Home' }).click()

  // The parked car survives a reload (IndexedDB).
  await page.reload()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()

  await page.getByRole('button', { name: 'Moved the car' }).click()
  await page.getByRole('button', { name: 'No ticket' }).click()
  await tabs.getByRole('button', { name: 'Stats' }).click()
  await expect(page.getByRole('heading', { name: 'Your parking record' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Records' })).toContainText('Longest stay')
  await expect(page.getByText(/zero-ticket|streak/)).toHaveCount(0)
  await expect(page.getByText('Your best blocks')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Stats' })).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('works offline after the first visit', async ({ page, context }) => {
  await page.goto('/app/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.evaluate(() =>
    localStorage.setItem(
      'dodger.prefs',
      JSON.stringify({
        state: {
          onboarded: true,
          home: [-73.9795, 40.6748],
          zones: { green: 5, yellow: 9, red: 14 },
          calendarEdits: {},
          expandRed: false,
        },
        version: 1,
      }),
    ),
  )
  await page.reload()
  await expect(page.getByRole('button', { name: 'Find a spot' })).toBeVisible()
  await page.waitForTimeout(2000) // let the controlled page cache map tiles

  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await startDrive(page)
  await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
})

test('first run saves where the car is, then asks about reminders', async ({ page }) => {
  await page.goto('/app/')
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByRole('button', { name: 'Continue in browser' }).click()
  // Location is allowed in this browser, so Use my location finds the block straight away (6th Ave near Union).
  await tapWithFreshFix(page, /Use my location/)
  await expect(page.getByRole('button', { name: 'Save spot' })).toBeDisabled()
  await page.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
  await page.getByRole('button', { name: 'Save spot' }).click()
  // No home pin yet, and saving still works; the reminders ask comes next (the calendar version here, as above).
  const ask = page.getByRole('dialog', { name: 'Add your move time to your calendar' })
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
})

test(
  'parked in a sweep that’s on: no reminders to set, and no calendar offered',
  // Monday 12:30 PM: the north side of President St (6th to 5th Ave) is swept 11:30 AM to 1 PM, so the move time is
  // now and every reminder's time has passed.
  { annotation: { type: 'clock', description: '2027-01-04T12:30:00-05:00' } },
  async ({ page }) => {
    await page.goto('/app/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await page.getByRole('button', { name: 'Continue in browser' }).click()
    await tapWithFreshFix(page, /Use my location/)
    await page
      .getByRole('radiogroup', { name: 'Which side did you park on?' })
      .getByRole('radio', { name: /North/ })
      .click()
    await page.getByRole('button', { name: 'Save spot' }).click()
    // Nothing to ask about: no reminders ask, and the toast says so.
    await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
    await expect(page.getByRole('dialog', { name: /Add your move time|Get reminded/ })).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText('No reminders left')
    // Reminders says why there's no calendar button, and offers none.
    await page.getByRole('button', { name: /No reminders left\. Manage reminders/ }).click()
    await expect(page.getByText('No reminders left before this move. Nothing to add to your calendar.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add to calendar' })).toHaveCount(0)
  },
)

test('someone set up before the car-first run keeps their home and rings', async ({ page }) => {
  await page.goto('/app/')
  // dodger.prefs as the old onboarding saved it: home and rings sized by hand.
  await page.evaluate(() =>
    localStorage.setItem(
      'dodger.prefs',
      JSON.stringify({
        state: {
          onboarded: true,
          home: [-73.9795, 40.6748],
          zones: { green: 6, yellow: 11, red: 17 },
          calendarEdits: {},
          expandRed: false,
        },
        version: 2,
      }),
    ),
  )
  await page.reload()
  await expect(page.getByRole('button', { name: /Find a spot/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Move your car less often' })).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'You' }).click()
  await page.getByRole('button', { name: /Home and walking distance/ }).click()
  await expect(page.getByText('Your rings: 6, 11 and 17 min.')).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  const zones = await page.evaluate(() => JSON.parse(localStorage.getItem('dodger.prefs')!).state.zones)
  expect(zones).toEqual({ green: 6, yellow: 11, red: 17 })
})

/** The route builds on the map and holds for Start driving; with no map (its tiles unreachable) the drive just starts. */
async function startDrive(page: Page) {
  const start = page.getByRole('button', { name: 'Start driving' })
  await expect(start.or(page.getByRole('button', { name: 'Parked here' }))).toBeVisible({ timeout: 15_000 })
  if (await start.isVisible()) await start.click()
}

test.describe('location not yet allowed', () => {
  test.use({ permissions: [] })

  test('asks in the app before the system prompt, and has a way on without it', async ({ page }) => {
    await page.goto('/app/')
    await page.evaluate(() =>
      localStorage.setItem(
        'dodger.prefs',
        JSON.stringify({
          state: {
            onboarded: true,
            home: [-73.9795, 40.6748],
            zones: { green: 5, yellow: 9, red: 14 },
            calendarEdits: {},
            expandRed: false,
          },
          version: 1,
        }),
      ),
    )
    await page.reload()
    // Opening the app asks for nothing.
    await expect(page.getByRole('button', { name: 'Find a spot' })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // Driving now needs a start: the app says why first. (Headless Chromium reports location as blocked, so this is
    // the turn-it-back-on version of the ask.)
    await page.getByRole('button', { name: 'Find a spot' }).click()
    await expect(page.getByRole('dialog', { name: /Location is off|Start the route where you are/ })).toBeVisible()
    await page.getByRole('button', { name: 'Start from home' }).click()
    await startDrive(page)
    await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
  })
})

test.describe('a wrong turn never strands the driver', () => {
  const prefs = {
    state: {
      onboarded: true,
      home: WRONG_TURN_HOME,
      zones: { green: 5, yellow: 9, red: 14 },
      calendarEdits: {},
      expandRed: false,
    },
    version: 2,
  }
  /** Away from the route planned near home: up by 4th Ave and Bergen. */
  const elsewhere: [number, number] = [-73.9815, 40.6825]

  test('driving off the route plans a new one from where you are', async ({ page, context }) => {
    await page.goto('/app/')
    await page.evaluate((p) => localStorage.setItem('dodger.prefs', JSON.stringify(p)), prefs)
    await page.reload()
    await page.getByRole('button', { name: 'Find a spot' }).click()
    await startDrive(page)
    await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
    // On the route where it starts, then a wrong turn: drive away from it. The line leaves every block of the route
    // within 100 m (tests/wrongTurnLine.test.ts checks it against the street data).
    await page.waitForTimeout(1500)
    const driven = drive(context, WRONG_TURN_FROM, WRONG_TURN_TO, 15)
    // It notices within a few seconds (about 4 s in, at 15 m/s), plans from here, and the new route starts where you
    // are. The wait allows for a loaded machine.
    await expect(page.locator('.drive-notice').first()).toContainText(/Off the route|Finding a new way/, {
      timeout: 15_000,
    })
    await driven
    await expect(page.locator('.drive-notice')).toHaveCount(0, { timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible()
  })

  test('a route planned from a car you’ve left follows you once you drive', async ({ page, context }) => {
    // Save the car where GPS is (6th Ave near Union).
    await page.goto('/app/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await page.getByRole('button', { name: 'Continue in browser' }).click()
    await tapWithFreshFix(page, /Use my location/)
    await page.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
    await page.getByRole('button', { name: 'Save spot' }).click()
    await page
      .getByRole('dialog', { name: 'Add your move time to your calendar' })
      .getByRole('button', { name: 'Not now' })
      .click()
    await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
    await page.evaluate((home) => {
      const saved = JSON.parse(localStorage.getItem('dodger.prefs')!)
      saved.state.home = home
      localStorage.setItem('dodger.prefs', JSON.stringify(saved))
    }, prefs.state.home)
    // The phone is somewhere else now. Before driving, the route still starts at the parked car.
    await context.setGeolocation({ longitude: elsewhere[0], latitude: elsewhere[1] })
    await page.reload()
    await page.getByRole('button', { name: 'Find a spot' }).click()
    // Standing still away from the car: walk to it first. (With the map up that's after Start driving; with no map
    // tiles, as here, it comes up by itself.)
    const wait = page.getByRole('dialog', { name: 'Head to your car' })
    const start = page.getByRole('button', { name: 'Start driving' })
    await expect(wait.or(start).first()).toBeVisible({ timeout: 15_000 })
    if (!(await wait.isVisible())) await start.click()
    await expect(wait).toBeVisible()
    // GPS jumping 10–20 m around one spot isn't driving, and neither is one 120 m jump that then stays put. Longer than
    // the 6 s it takes to count as driving (SUSTAIN_MS in reroute.ts).
    const jitter = [
      [15, 0],
      [-12, 8],
      [4, -18],
      [-16, -6],
      [10, 14],
      [0, 0],
      [-14, 10],
      [18, -4],
    ]
    for (const [dx, dy] of [...jitter, ...jitter.map(([x, y]) => [x + 120, y])]) {
      await context.setGeolocation({ longitude: elsewhere[0] + dx / 84_300, latitude: elsewhere[1] + dy / 111_000 })
      await page.waitForTimeout(700)
    }
    await context.setGeolocation({ longitude: elsewhere[0], latitude: elsewhere[1] })
    await expect(wait).toBeVisible()
    await expect(wait.getByRole('heading', { name: 'Head to your car' })).toBeVisible()
    // Driving from here, for about 8 s: you're in the car already. The drive starts on a route planned from the phone,
    // not from the old spot, so it never says you're off it.
    await drive(context, elsewhere, [-73.9823, 40.6831], 12)
    await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(6000)
    await expect(page.locator('.drive-notice')).toHaveCount(0)
  })
})

/** Move the browser's GPS from `a` to `b` at `mps`, one fix every half second. */
async function drive(context: BrowserContext, a: [number, number], b: [number, number], mps: number) {
  const m = Math.hypot((b[0] - a[0]) * 84_300, (b[1] - a[1]) * 111_000)
  const n = Math.max(1, Math.round(m / (mps / 2)))
  for (let i = 1; i <= n; i++) {
    const t = i / n
    await context.setGeolocation({ longitude: a[0] + (b[0] - a[0]) * t, latitude: a[1] + (b[1] - a[1]) * t })
    await new Promise((r) => setTimeout(r, 500))
  }
}

// DODGER-209: a block tapped while Save spot still says Finding you… stays picked when the GPS fix arrives later.
test.describe('a tapped block wins over a late GPS fix', () => {
  /** GPS answers 8 s late, the way a phone does on a cold fix, and well after the test's tap. */
  const slowGps = () => {
    const g = navigator.geolocation
    const watch = g.watchPosition.bind(g)
    const once = g.getCurrentPosition.bind(g)
    g.watchPosition = (ok, err, o) => watch((p) => void setTimeout(() => ok(p), 8000), err, o)
    g.getCurrentPosition = (ok, err, o) => once((p) => void setTimeout(() => ok(p), 8000), err, o)
  }
  /** Taps the map well north of the GPS position (6th Ave near Union, on President St), so it's another block. */
  const tapNorth = async (page: Page, map: string) => {
    // A map that hasn't drawn yet can't take a tap (a person couldn't tap it either).
    await expect(page.locator(`${map} canvas`).first()).toBeVisible()
    const box = (await page.locator(map).first().boundingBox())!
    await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.12)
  }
  const sheetBlock = (page: Page) => page.getByRole('heading', { level: 2 }).first()

  test('Save where I parked', async ({ page }) => {
    await page.addInitScript(slowGps)
    await page.goto('/app/')
    await page.evaluate(() =>
      localStorage.setItem(
        'dodger.prefs',
        JSON.stringify({
          state: {
            onboarded: true,
            home: [-73.9795, 40.6748],
            zones: { green: 5, yellow: 9, red: 14 },
            calendarEdits: {},
            expandRed: false,
          },
          version: 2,
        }),
      ),
    )
    await page.reload()
    await tapWithFreshFix(page, 'Save where I parked')
    await expect(page.getByText('Finding you…')).toBeVisible()
    await tapNorth(page, '.map')
    // The sheet names the tapped block, once its streets are in (they may still be loading on a slow machine).
    await expect(sheetBlock(page)).not.toHaveText(/Where.s the car|Loading/, { timeout: 15_000 })
    const tapped = await sheetBlock(page).innerText()
    expect(tapped).not.toMatch(/President/)
    // Past the fix: the sheet still shows the tapped block.
    await page.waitForTimeout(9000)
    await expect(sheetBlock(page)).toHaveText(tapped)
  })

  test('first run, Use my location', async ({ page }) => {
    await page.addInitScript(slowGps)
    await page.goto('/app/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await page.getByRole('button', { name: 'Continue in browser' }).click()
    await tapWithFreshFix(page, /Use my location/)
    await expect(page.getByText('Finding you…')).toBeVisible()
    await tapNorth(page, '.map')
    // The sheet names the tapped block, once its streets are in (they may still be loading on a slow machine).
    await expect(sheetBlock(page)).not.toHaveText(/Where.s the car|Loading/, { timeout: 15_000 })
    const tapped = await sheetBlock(page).innerText()
    expect(tapped).not.toMatch(/President/)
    await page.waitForTimeout(9000)
    await expect(sheetBlock(page)).toHaveText(tapped)
  })
})

// DODGER-218: a rough fix (wifi indoors, say) doesn't place the car; Save spot asks for a tap instead.
test('Save where I parked asks for a tap when GPS is too rough to pick the block', async ({ page, context }) => {
  await context.setGeolocation({ longitude: -73.9787, latitude: 40.6752, accuracy: 400 })
  await page.goto('/app/')
  await page.evaluate(() =>
    localStorage.setItem(
      'dodger.prefs',
      JSON.stringify({
        state: {
          onboarded: true,
          home: [-73.9795, 40.6748],
          zones: { green: 5, yellow: 9, red: 14 },
          calendarEdits: {},
          expandRed: false,
        },
        version: 2,
      }),
    ),
  )
  await page.reload()
  await page.getByRole('button', { name: 'Save where I parked' }).click()
  await expect(page.getByText('Finding you…')).toBeVisible()
  await expect(page.getByText('Tap the block your car is on.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('radiogroup', { name: 'Which side did you park on?' })).toHaveCount(0)
})
