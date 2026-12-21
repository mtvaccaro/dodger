import { expect, test, type Page } from '@playwright/test'
import { GET as icsHandler } from '../api/ics.js'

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
  await page.getByRole('button', { name: 'Adjust rings' }).click()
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
  await expect(page.getByText('Reading every parking sign')).toBeVisible()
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
  await page.getByRole('button', { name: /Use my location/ }).click()
  await expect(page.getByRole('button', { name: 'Save spot' })).toBeDisabled()
  await page.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
  await page.getByRole('button', { name: 'Save spot' }).click()
  // No home pin yet, and saving still works; the reminders ask comes next (the calendar version here, as above).
  const ask = page.getByRole('dialog', { name: 'Add your move time to your calendar' })
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
})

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
