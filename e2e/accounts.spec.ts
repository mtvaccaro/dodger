import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * Accounts against the production build, with /api faked in the browser: the account ask after the first Save spot,
 * signing in with an emailed code, the spot reaching the server, and sign-out clearing the phone. The real server
 * code is covered by tests/accounts.test.ts and sync by tests/sync.test.ts.
 */

type Fake = { sendStatus: number; codes: string[]; tries: string[]; moves: string[]; cars: Record<string, unknown>[]; prefs: unknown; signedOut: boolean }

async function fakeApi(context: BrowserContext): Promise<Fake> {
  const fake: Fake = { sendStatus: 200, codes: [], tries: [], moves: [], cars: [], prefs: null, signedOut: false }
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => ({
    status,
    contentType: 'application/json',
    headers,
    body: JSON.stringify(body),
  })
  await context.route('**/api/auth/**', async (route) => {
    const url = new URL(route.request().url())
    const body = route.request().postDataJSON?.() ?? {}
    if (url.pathname.endsWith('/get-session')) return route.fulfill(json(null))
    if (url.pathname.endsWith('/send-verification-otp')) {
      if (fake.sendStatus !== 200) return route.fulfill(json({ code: 'EMAIL_FAILED' }, fake.sendStatus))
      fake.codes.push(body.email)
      return route.fulfill(json({ success: true }))
    }
    if (url.pathname.endsWith('/sign-in/email-otp')) {
      fake.tries.push(body.otp)
      if (body.otp !== '424242') return route.fulfill(json({ code: 'INVALID_OTP', message: 'Invalid OTP' }, 400))
      return route.fulfill(
        json({ token: 't1', user: { id: 'u1', email: body.email } }, 200, { 'set-auth-token': 't1' }),
      )
    }
    if (url.pathname.endsWith('/sign-out')) {
      fake.signedOut = true
      return route.fulfill(json({ success: true }))
    }
    return route.fulfill(json({}, 404))
  })
  await context.route('**/api/me**', async (route) => {
    const req = route.request()
    if (req.headers().authorization !== 'Bearer t1') return route.fulfill(json({ error: 'sign in' }, 401))
    const url = new URL(req.url())
    const body = req.postDataJSON?.() ?? {}
    if (req.method() === 'GET') {
      const car = fake.cars.find((c) => !c.leftAt) ?? null
      // Like the real server, moves it has taken come back in history, so a later pull doesn't send them again.
      const history = fake.cars.filter((c) => c.leftAt)
      return route.fulfill(json({ user: { id: 'u1' }, prefs: fake.prefs, car, history, nextBefore: null }))
    }
    if (url.pathname === '/api/me/prefs') {
      fake.prefs = { data: body.data, updatedAt: body.updatedAt }
      return route.fulfill(json({ saved: true, prefs: fake.prefs }))
    }
    if (url.pathname === '/api/me/car') {
      fake.cars = [...fake.cars.filter((c) => c.id !== body.car.id), body.car]
      return route.fulfill(json({ car: body.car }))
    }
    if (url.pathname === '/api/me/car/leave') {
      fake.moves.push(body.id)
      const had = fake.cars.find((c) => c.id === body.id)
      const left = { ...(had ?? body.car), id: body.id, leftAt: body.leftAt, ticket: body.ticket }
      fake.cars = [...fake.cars.filter((c) => c.id !== body.id), left]
    }
    return route.fulfill(json({ result: 'left' }))
  })
  // Push isn't part of this test.
  await context.route('**/api/push/**', (route) => route.fulfill(json({ error: 'off' }, 503)))
  return fake
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-05T08:00:00-05:00') })
})

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Main' })
const ask = (page: Page) => page.getByRole('heading', { name: 'Keep your spot on every phone' })
const wall = (page: Page) => page.getByRole('heading', { name: 'Create your free account to keep using Dodger' })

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

/** First run up to the first saved spot. */
async function firstSave(page: Page) {
  await page.goto('/app/')
  await page.getByRole('button', { name: 'Get started' }).click()
  await expect(page.getByRole('heading', { name: 'Where’s your car?' })).toBeVisible()
  await tapWithFreshFix(page, /Use my location/)
  await page.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
  await page.getByRole('button', { name: 'Save spot' }).click()
  // Headless Chromium has notifications blocked, so the first save offers the calendar (ReminderAsk).
  const calendar = page.getByRole('dialog', { name: 'Add your move time to your calendar' })
  await expect(
    calendar.or(page.getByRole('button', { name: 'Moved the car' })).or(page.getByRole('dialog', { name: /free account/ })).first(),
  ).toBeVisible({ timeout: 15_000 })
  if (await calendar.isVisible()) await calendar.getByRole('button', { name: 'Not now' }).click()
}
/** From Home, parked: move the car, then save where it is now. */
async function nextSave(page: Page) {
  await page.getByRole('button', { name: 'Moved the car' }).click()
  await page.getByRole('button', { name: 'No ticket' }).click()
  await tapWithFreshFix(page, 'Save where I parked')
  await page.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
  await page.getByRole('button', { name: 'Save spot' }).click()
}

/** A day and a bit later: past the free day. */
async function dayLater(page: Page) {
  await page.clock.fastForward('25:00:00')
}
/** Home set, so Find a spot plans a route instead of asking where home is. */
async function setHome(page: Page) {
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('dodger.prefs')!)
    p.state.home = [-73.9787, 40.6752]
    localStorage.setItem('dodger.prefs', JSON.stringify(p))
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
}

test('inside the free day nothing is asked: saves, moves and more saves', async ({ page, context }) => {
  await fakeApi(context)
  await firstSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await nextSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await expect(ask(page)).toHaveCount(0)
  await expect(wall(page)).toHaveCount(0)
})

test('after the free day: the parked card works, Find a spot and Save spot hit the wall, signing in carries the spots up; sign out keeps the day used', async ({
  page,
  context,
}) => {
  const fake = await fakeApi(context)
  await firstSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await setHome(page)
  await dayLater(page)

  // The car stays in sight: no wall over the parked card.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await expect(wall(page)).toHaveCount(0)

  // Find a spot: the wall, with Back and no Not now. Back returns to the parked card.
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await expect(wall(page)).toBeVisible()
  await expect(page.getByText('Your parked spot, its reminders, Stats and You work without an account.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Not now' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(wall(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()

  // Moved the car still works; saving the next spot asks first.
  await nextSave(page)
  await expect(wall(page)).toBeVisible()

  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByText('Enter an email address like name@example.com.')).toBeVisible()
  await page.getByLabel('Email').fill('Driver@Example.com')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByRole('heading', { name: 'Enter the code from your email' })).toBeVisible()
  expect(fake.codes).toEqual(['driver@example.com'])

  // Six boxes over one input: typing the sixth digit signs in, with no button press.
  const code = page.getByLabel('6-digit code', { exact: true })
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code')
  await code.pressSequentially('111111')
  await expect(page.getByText('That code didn’t work. Check the email, or send a new code.')).toBeVisible()
  await expect(code).toHaveAttribute('aria-invalid', 'true')
  // Backspace steps back through the boxes.
  await code.press('Backspace')
  await code.press('Backspace')
  await expect(page.locator('.code-box.filled')).toHaveCount(4)
  for (let i = 0; i < 4; i++) await code.press('Backspace')
  await expect(page.locator('.code-box.filled')).toHaveCount(0)
  await code.pressSequentially('424242')

  // Signed in, the save goes on (a spot saved before, so no reminders ask): Home.
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  // One try per full code: no double submit.
  expect(fake.tries).toEqual(['111111', '424242'])
  await expect(wall(page)).toHaveCount(0)
  // Carry-over: the spot saved after the wall, and the first spot as a move.
  await expect.poll(() => fake.cars.filter((c) => !c.leftAt).length, { timeout: 15_000 }).toBe(1)
  await expect.poll(() => fake.moves.length).toBe(1)
  await expect.poll(() => fake.prefs !== null).toBe(true)
  expect(fake.cars.find((c) => !c.leftAt)).not.toHaveProperty('hasPhoto')
  // Signed in, Find a spot plans with no ask.
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await expect(wall(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()

  // You → Account → Sign out: back to a signed-out first run.
  await tabs(page).getByRole('button', { name: 'You' }).click()
  await page.getByRole('button', { name: /Account/ }).click()
  await expect(page.getByText('Signed in as driver@example.com')).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign out of Dodger?' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Move your car less often' })).toBeVisible()
  expect(fake.signedOut).toBe(true)
  expect(await page.evaluate(() => localStorage.getItem('dodger.session'))).toBeNull()
  // Signing out isn't a new free day: the first save asks, and with no spot the wall doesn't promise one.
  expect(await page.evaluate(() => localStorage.getItem('dodger.firstUsedAt'))).not.toBeNull()
  await firstSave(page)
  await expect(wall(page)).toBeVisible()
  await expect(page.getByText('The map and each block’s rules work without an account.')).toBeVisible()
  await expect(page.getByText(/Your parked spot/)).toHaveCount(0)
})

test('after the free day, Find a spot with no home asks for the account before Where’s home', async ({ page, context }) => {
  await fakeApi(context)
  await firstSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await dayLater(page)
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await expect(wall(page)).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(wall(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
})

test('You → Sign in says nothing about a free day', async ({ page, context }) => {
  await fakeApi(context)
  await firstSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await tabs(page).getByRole('button', { name: 'You' }).click()
  await page.getByRole('button', { name: /Sign in/ }).first().click()
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByText(/In 24 hours/)).toHaveCount(0)
})

test('the wall never traps anyone: when the code can’t be sent, Not now comes back and the save goes on', async ({
  page,
  context,
}) => {
  const fake = await fakeApi(context)
  fake.sendStatus = 502
  await firstSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await dayLater(page)
  await nextSave(page)
  await expect(wall(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Not now' })).toHaveCount(0)
  await page.getByLabel('Email').fill('driver@example.com')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByText('Couldn’t send the email. Try again in a minute.')).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(wall(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  // For the rest of this launch, nothing more is asked: no wall, no ask, no line about a free day.
  await nextSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await expect(wall(page)).toHaveCount(0)
  await expect(ask(page)).toHaveCount(0)
})

test('a phone in use before the wall gets one ask with Not now; its free day starts then', async ({ page, context }) => {
  await fakeApi(context)
  // Beta: a phone with a spot saved before this version, whose first launch of it finds that spot.
  await firstSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await page.evaluate(() => {
    localStorage.removeItem('dodger.accountCohort')
    localStorage.removeItem('dodger.firstUsedAt')
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('dodger.accountCohort'))).toBe('beta')
  expect(await page.evaluate(() => localStorage.getItem('dodger.firstUsedAt'))).toBeNull()

  await nextSave(page)
  await expect(ask(page)).toBeVisible()
  await expect(page.getByText('In 24 hours, you’ll need a free account to find spots, drive routes and save where you parked.')).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('dodger.firstUsedAt'))).not.toBeNull()

  // The ask doesn't come again inside the day; after it, the wall.
  await nextSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await expect(ask(page)).toHaveCount(0)
  await dayLater(page)
  await nextSave(page)
  await expect(wall(page)).toBeVisible()
})

test('with no accounts on the server, nothing is ever blocked', async ({ page }) => {
  await firstSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await dayLater(page)
  await nextSave(page)
  await expect(page.getByRole('button', { name: 'Moved the car' })).toBeVisible()
  await expect(ask(page)).toHaveCount(0)
  await expect(wall(page)).toHaveCount(0)
})
