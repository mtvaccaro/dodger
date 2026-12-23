import { expect, test, type Page } from '@playwright/test'

/**
 * The parts of the Sunday device checklist a browser can cover, against the production build. Two projects run this
 * file (playwright.config.ts): `iphone-safari` (WebKit, iPhone 15 user agent) and `android-chrome` (Chromium, Pixel 7).
 * The production build ignores the dev server's ?ua= previews, so in-app browsers are set with real user agents here.
 * What still needs a real phone (Home Screen install, push, GPS in a car, calendar from the installed app) is in
 * docs/beta-test-checklist.md.
 */

const iphone = () => test.info().project.name === 'iphone-safari'
const android = () => test.info().project.name === 'android-chrome'

const UA = {
  chromeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  firefoxIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  edgeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.2903.68 Mobile/15E148 Safari/605.1.15',
  oldChromeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1',
  instagramIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.109 (iPhone15,4; iOS 18_2; en_US; en; scale=3.00; 1179x2556)',
  gmailIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 GmailApp/6.0',
  instagramAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 Instagram 360.0.0.30.109 Android',
}

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Main' })

/**
 * Reminders depend on the time: a spot saved during its own sweep has none left to set. Every test runs at a fixed
 * time so it passes the same whenever it runs: a Tuesday morning, two sweeps of the GPS block (President St) still
 * ahead. A test can set another time with a `clock` annotation.
 */
test.beforeEach(async ({ page }, info) => {
  const at = info.annotations.find((a) => a.type === 'clock')?.description ?? '2027-01-05T08:00:00-05:00'
  await page.clock.install({ time: new Date(at) })
})

/** Welcome → (the iPhone install guide, skipped) → Where's your car? */
async function toCarStep(page: Page) {
  await page.goto('/app/')
  await expect(page.getByRole('heading', { name: 'Move your car less often' })).toBeVisible()
  await page.getByRole('button', { name: 'Get started' }).click()
  if (iphone()) await page.getByRole('button', { name: 'Continue in browser' }).click()
  await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
}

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

/** First run: save the car where location says it is (6th Ave near Union), and leave the ask at the reminders. */
async function saveSpotFromFirstRun(page: Page) {
  await toCarStep(page)
  await tapWithFreshFix(page, /Use my location/)
  await expect(page.getByRole('button', { name: 'Save spot' })).toBeDisabled()
  await page.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
  await page.getByRole('button', { name: 'Save spot' }).click()
}

/** Set prefs as Settings would (zustand persist reads them on load), then reload. */
async function patchPrefs(page: Page, state: Record<string, unknown>) {
  await page.evaluate((patch) => {
    const saved = JSON.parse(localStorage.getItem('dodger.prefs') ?? '{"state":{},"version":2}')
    saved.state = { ...saved.state, ...patch }
    localStorage.setItem('dodger.prefs', JSON.stringify(saved))
  }, state)
  await page.reload()
}

/**
 * Headless Chromium reports notifications as already blocked, so the reminders ask would never show. Start from the
 * state of a phone that hasn't been asked yet; the system prompt then answers Don't allow.
 */
async function notificationsNotAskedYet(page: Page) {
  await page.addInitScript(() => {
    let state: NotificationPermission = 'default'
    Object.defineProperty(Notification, 'permission', { get: () => state, configurable: true })
    Notification.requestPermission = async () => (state = 'denied')
  })
}

const SET_UP = {
  onboarded: true,
  welcomed: true,
  home: [-73.9795, 40.6748],
  zones: { green: 5, yellow: 9, red: 14 },
  calendarEdits: {},
  expandRed: false,
}

/** Nothing on the page is wider than the phone. */
async function expectNoSideScroll(page: Page) {
  const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  expect(scroll).toBeLessThanOrEqual(width)
}

test.describe('first run on this phone', () => {
  test('iPhone in Safari opens on the Home Screen guide, and Continue in browser sticks', async ({ page }) => {
    test.skip(!iphone(), 'iPhone only')
    await page.goto('/app/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await expect(page.getByRole('heading', { name: 'Put Dodger on your Home Screen' })).toBeVisible()
    await expect(page.getByText('iPhone only sends reminders to Home Screen apps.')).toBeVisible()
    // Safari's own steps, with no "open this in Safari" hint.
    await expect(page.getByText(/in Safari’s toolbar/)).toBeVisible()
    await expect(page.getByText(/Add to Home Screen/).first()).toBeVisible()
    await expect(page.getByText('Open this page in Safari and do it there.', { exact: false })).toHaveCount(0)
    await expectNoSideScroll(page)
    await page.getByRole('button', { name: 'Continue in browser' }).click()
    await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
    // A reload doesn't bring the guide back.
    await page.reload()
    await page.getByRole('button', { name: 'Get started' }).click()
    await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
  })

  test('opened from the iPhone Home Screen, setup starts without the guide', async ({ page }) => {
    test.skip(!iphone(), 'iPhone only')
    // What a Home Screen launch looks like to the page.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { get: () => true })
      const real = window.matchMedia.bind(window)
      window.matchMedia = (q: string) =>
        q.includes('display-mode: standalone') ? ({ ...real(q), matches: true, media: q } as MediaQueryList) : real(q)
    })
    await page.goto('/app/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
  })

  test('Android in Chrome has no install gate', async ({ page }) => {
    test.skip(!android(), 'Android only')
    await page.goto('/app/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Continue in browser' })).toHaveCount(0)
  })

  test('the app installs: manifest, icons and service worker are served', async ({ page, request }) => {
    await page.goto('/app/')
    const href = await page.locator('link[rel="manifest"]').getAttribute('href')
    expect(href).toBeTruthy()
    const manifestUrl = new URL(href!, page.url())
    const manifest = await (await request.get(manifestUrl.href)).json()
    expect(manifest).toMatchObject({ name: 'Dodger', display: 'standalone', start_url: '/app/', scope: '/app/' })
    for (const icon of manifest.icons as { src: string }[])
      expect((await request.get(new URL(icon.src, manifestUrl).href)).status(), icon.src).toBe(200)
    // iPhone's Home Screen icon.
    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
    expect(touch).toBeTruthy()
    expect((await request.get(new URL(touch!, page.url()).href)).status()).toBe(200)
    const sw = await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL)
    expect(sw).toContain('/app/')
  })
})

test.describe('reminders ask after the first save', () => {
  test('iPhone in the browser: no push, so the calendar leads and says why', async ({ page }) => {
    test.skip(!iphone(), 'iPhone only')
    await saveSpotFromFirstRun(page)
    const ask = page.getByRole('dialog', { name: 'Add your move time to your calendar' })
    await expect(ask).toBeVisible()
    await expect(ask.getByRole('button', { name: 'Turn on reminders' })).toHaveCount(0)
    await expect(ask.getByText(/Home Screen/).first()).toBeVisible()
    await ask.getByRole('button', { name: 'Not now' }).click()
    await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  })

  test('Android: Turn on reminders, notifications blocked → the ask offers the calendar', async ({ page }) => {
    test.skip(!android(), 'Android only')
    await notificationsNotAskedYet(page)
    await saveSpotFromFirstRun(page)
    const ask = page.getByRole('dialog', { name: 'Get reminded before the sweep' })
    await expect(ask).toBeVisible()
    await expect(ask.getByRole('button', { name: 'Use my calendar instead' })).toBeVisible()
    // The system prompt answers Don't allow: the same screen turns to the calendar and says how to allow them later.
    await ask.getByRole('button', { name: 'Turn on reminders' }).click()
    const cal = page.getByRole('dialog', { name: 'Add your move time to your calendar' })
    await expect(cal).toBeVisible()
    await expect(cal.getByText('Notifications are off for Dodger.', { exact: false })).toBeVisible()
    await expect(cal.getByRole('button', { name: 'Add to calendar' })).toBeVisible()
    await cal.getByRole('button', { name: 'Not now' }).click()
    await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
    await expect(page.getByRole('status')).toContainText('Reminders off')
    await page.getByRole('button', { name: /Manage reminders/ }).click()
    await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible()
    await expect(page.getByText('Notifications are off for Dodger')).toBeVisible()
    // Android offers Google Calendar or another calendar app.
    await page.getByRole('button', { name: 'Add to calendar' }).first().click()
    await expect(page.getByRole('link', { name: 'Google Calendar' })).toHaveAttribute('href', /calendar\.google\.com/)
    await expect(page.getByRole('button', { name: 'Other calendar app' })).toBeVisible()
    // The answer is kept, so the next save doesn't ask again (reminderStepFor: 'none' once denied).
    expect(await page.evaluate(() => Notification.permission)).toBe('denied')
  })

  test('Android: notifications already blocked for the site → the calendar ask, once', async ({ page }) => {
    test.skip(!android(), 'Android only')
    // Headless Chromium starts with notifications blocked.
    await saveSpotFromFirstRun(page)
    const cal = page.getByRole('dialog', { name: 'Add your move time to your calendar' })
    await expect(cal).toBeVisible({ timeout: 15_000 })
    await expect(cal.getByRole('button', { name: 'Turn on reminders' })).toHaveCount(0)
    await cal.getByRole('button', { name: 'Not now' }).click()
    await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  })

  test('Android: Use my calendar instead skips the system prompt and later saves don’t ask', async ({ page }) => {
    test.skip(!android(), 'Android only')
    await notificationsNotAskedYet(page)
    await saveSpotFromFirstRun(page)
    const ask = page.getByRole('dialog', { name: 'Get reminded before the sweep' })
    await ask.getByRole('button', { name: 'Use my calendar instead' }).click()
    await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
    expect(await page.evaluate(() => Notification.permission)).toBe('default')
    expect(await page.evaluate(() => localStorage.getItem('dodger.reminderChoice'))).toContain('calendar')
  })
})

test('parked card, route preview and the tab bar', async ({ page }) => {
  await notificationsNotAskedYet(page)
  await saveSpotFromFirstRun(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click()
  // Home leads with the move time; Find a spot sits above the tab bar without scrolling.
  await expect(page.locator('.move-hero')).toContainText(/Good until|Good for|Move in|Move now/)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  const bar = tabs(page)
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  const find = page.getByRole('button', { name: 'Find a spot' })
  const [findBox, barBox] = [(await find.boundingBox())!, (await bar.boundingBox())!]
  expect(findBox.y + findBox.height).toBeLessThanOrEqual(barBox.y)
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
  await expectNoSideScroll(page)

  // Each tab opens its page; the bar stays.
  await bar.getByRole('button', { name: 'Stats' }).click()
  await expect(page.getByRole('heading', { name: 'Your parking record' })).toBeVisible()
  await bar.getByRole('button', { name: 'You' }).click()
  await expect(page.getByRole('heading', { name: 'You' })).toBeVisible()
  await expectNoSideScroll(page)
  await bar.getByRole('button', { name: 'Home' }).click()

  // The spot on the full map hides the bar; Back brings it back.
  await page.locator('.spot-card-main').click()
  await expect(bar).toHaveCount(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(bar).toBeVisible()

  // With a home set, Find a spot builds the route from the car and holds it for Start driving, with no tab bar.
  await patchPrefs(page, { home: SET_UP.home, zones: SET_UP.zones })
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  // The route preview needs the map's style loaded; before that, a plan goes straight to the drive.
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Find a spot' }).click()
  const start = page.getByRole('button', { name: 'Start driving' })
  const parkedHere = page.getByRole('button', { name: 'Parked here' })
  await expect(start.or(parkedHere)).toBeVisible({ timeout: 30_000 })
  await expect(bar).toHaveCount(0)
  // Either path: the route preview (Start driving), or straight to the drive when the plan beat the map's style.
  if (await start.isVisible()) {
    await expectNoSideScroll(page)
    await start.click()
  }
  await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
  await expect(bar).toHaveCount(0)
  await page.getByRole('button', { name: 'End drive' }).click()
  await expect(bar).toBeVisible()
  // The car is still parked, and survives a reload.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
})

test('reloads offline after the first visit', async ({ page, context }) => {
  await page.goto('/app/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await patchPrefs(page, SET_UP)
  await expect(page.getByRole('button', { name: 'Find a spot' })).toBeVisible()
  // Wait until the service worker controls the page, then give it a moment to cache what the map drew.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await page.waitForTimeout(2000)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Find a spot' })).toBeVisible()
  await expect(tabs(page)).toBeVisible()
  await page.getByRole('button', { name: 'Find a spot' }).click()
  const start = page.getByRole('button', { name: 'Start driving' })
  await expect(start.or(page.getByRole('button', { name: 'Parked here' }))).toBeVisible({ timeout: 30_000 })
  if (await start.isVisible()) await start.click()
  await expect(page.getByRole('button', { name: 'Parked here' })).toBeVisible({ timeout: 15_000 })
})

test.describe('location denied', () => {
  test.use({ permissions: [] })
  // Playwright's WebKit hands out the emulated position whatever the permission, so answer as Safari does after
  // Don't Allow. Headless Chromium already reports location as blocked.
  test.beforeEach(async ({ page }) => {
    if (iphone())
      await page.addInitScript(() => {
        const denied = { code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }
        navigator.geolocation.getCurrentPosition = (_ok, err) => void setTimeout(() => err?.(denied as GeolocationPositionError))
        navigator.geolocation.watchPosition = (_ok, err) => {
          setTimeout(() => err?.(denied as GeolocationPositionError))
          return 0
        }
      })
  })

  test('Where’s your car? says how to turn it back on and offers the map', async ({ page }) => {
    await toCarStep(page)
    await page.getByRole('button', { name: /Use my location/ }).click()
    // WebKit hasn't been asked yet, so Dodger explains first; headless Chromium reports location as already blocked.
    const ask = page.getByRole('dialog', { name: /Location is off for Dodger|Find the block you’re on/ })
    await expect(ask).toBeVisible()
    const use = ask.getByRole('button', { name: 'Use my location' })
    if (await use.isVisible()) {
      // Don't Allow at the system prompt: no dead end, the map pick opens.
      await use.click()
      await expect(page.getByText('Tap the block your car is on.')).toBeVisible()
      await page.getByRole('button', { name: 'Cancel' }).click()
      // The next try says location is off and how to turn it back on.
      await page.getByRole('button', { name: /Use my location/ }).click()
    }
    const off = page.getByRole('dialog', { name: 'Location is off for Dodger' })
    // The steps for this phone's settings.
    await expect(off.getByText(iphone() ? /Safari Websites/ : /left of the address bar/)).toBeVisible()
    await off.getByRole('button', { name: 'I’ll pick it on the map' }).click()
    await expect(page.getByRole('dialog', { name: 'Location is off for Dodger' })).toHaveCount(0)
    await expect(page.getByText('Tap the block your car is on.')).toBeVisible()
  })

  test('Find a spot starts from the parked car instead', async ({ page }) => {
    await page.goto('/app/')
    await patchPrefs(page, SET_UP)
    await expect(page.getByRole('button', { name: 'Find a spot' })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('button', { name: 'Find a spot' }).click()
    const ask = page.getByRole('dialog', { name: /Location is off for Dodger|Start the route where you are/ })
    await expect(ask).toBeVisible()
    const use = ask.getByRole('button', { name: 'Use my location' })
    // Don't Allow at the system prompt still plans the route; Start from home skips the question.
    if (await use.isVisible()) await use.click()
    else await page.getByRole('button', { name: 'Start from home' }).click()
    const start = page.getByRole('button', { name: 'Start driving' })
    await expect(start.or(page.getByRole('button', { name: 'Parked here' }))).toBeVisible({ timeout: 30_000 })
  })
})

test.describe('iPhone browsers other than Safari', () => {
  test.beforeEach(() => test.skip(!iphone(), 'iPhone only'))

  const steps: [string, string, RegExp][] = [
    ['Chrome', UA.chromeIos, /in Chrome’s address bar/],
    ['Firefox', UA.firefoxIos, /in Firefox, then/],
    ['Edge', UA.edgeIos, /at the bottom of Edge, then/],
  ]
  for (const [name, ua, step] of steps)
    test.describe(name, () => {
      test.use({ userAgent: ua })
      test(`${name} gets its own Add to Home Screen steps and the Safari fallback`, async ({ page }) => {
        await page.goto('/app/')
        await page.getByRole('button', { name: 'Get started' }).click()
        await expect(page.getByRole('heading', { name: 'Put Dodger on your Home Screen' })).toBeVisible()
        await expect(page.getByText(step)).toBeVisible()
        await expect(page.getByText(/Open this page in Safari and do it there/)).toBeVisible()
      })
    })

  test.describe('Chrome on iOS 16.1', () => {
    test.use({ userAgent: UA.oldChromeIos })
    test('sends you to Safari', async ({ page }) => {
      await page.goto('/app/')
      await page.getByRole('button', { name: 'Get started' }).click()
      await expect(page.getByRole('heading', { name: 'Open Dodger in Safari' })).toBeVisible()
      await expect(page.getByText('On this iOS version, only Safari can add Dodger to your Home Screen.')).toBeVisible()
    })
  })
})

test.describe('in-app browsers', () => {
  const cases: [string, string, 'iphone-safari' | 'android-chrome', string][] = [
    ['Instagram on iPhone', UA.instagramIos, 'iphone-safari', 'Safari'],
    ['Gmail on iPhone', UA.gmailIos, 'iphone-safari', 'Safari'],
    ['Instagram on Android', UA.instagramAndroid, 'android-chrome', 'Chrome'],
  ]
  for (const [name, ua, project, target] of cases)
    test.describe(name, () => {
      test.use({ userAgent: ua })
      test(`${name} says to open Dodger in ${target}, with the link to copy`, async ({ page }) => {
        test.skip(test.info().project.name !== project, `${project} only`)
        await page.goto('/app/')
        await page.getByRole('button', { name: 'Get started' }).click()
        await expect(page.getByRole('heading', { name: `Open Dodger in ${target}` })).toBeVisible()
        await expect(page.getByText(`Open in ${target}`)).toBeVisible()
        await page.getByRole('button', { name: 'Copy the link' }).click()
        await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible()
        await expect(page.getByText(`Open ${target}, tap the address bar and paste the link.`)).toBeVisible()
        // Someone who stays anyway can still set up.
        await page.getByRole('button', { name: 'Continue in browser' }).click()
        await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
      })
    })
})
