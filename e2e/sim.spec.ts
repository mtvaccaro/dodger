import { expect, test, type Page } from '@playwright/test'

/**
 * The drive simulator (sim.html) against a DODGER_SIM=1 build (playwright.config.ts): in two boroughs, load a car and a
 * home, build the route in the app, drive it at 10x, take a wrong turn, and park until the app asks "Parked on…?",
 * then Save spot. The sim's clock starts Tuesday 2027-01-05 at 8:00 AM, the same as the other e2e tests.
 */

const status = (page: Page) => page.locator('#status')
const summary = (page: Page) => page.locator('#summary')
const row = (page: Page, name: string) => summary(page).locator(`dt:text-is("${name}") + dd`)

// Astoria parks by waiting out the app's 90 s; the Upper West Side is driven by hand from the reroute on, and skips the wait.
for (const [preset, byHand] of [
  ['Queens: Astoria', false],
  ['Manhattan: Upper West Side', true],
] as const) {
  test(`simulated drive in ${preset}: route, wrong turn, reroute, ${byHand ? 'by hand, ' : ''}Parked on, Save spot`, async ({
    page,
  }) => {
    test.setTimeout(240_000)
    await page.goto('/app/sim.html')
    await page.locator('#preset').selectOption(preset)
    await page.locator('#speed').selectOption('10')
    await page.getByRole('button', { name: 'Load in app' }).click()
    const app = page.frameLocator('#frame')
    // The scenario saves the car on the block nearest its spot, and the app shows it parked.
    await expect(status(page)).toContainText('Parked:', { timeout: 60_000 })
    await expect(app.getByRole('button', { name: 'Find a spot' })).toBeVisible()

    // Play: Find a spot, the route reveal, Start driving, then the car drives the route.
    await page.getByRole('button', { name: 'Play' }).click()
    await expect(row(page, 'First route')).toContainText('blocks', { timeout: 60_000 })
    await expect(status(page)).toHaveText(/Driving · car on the route · [1-9]\d{2,} of/, { timeout: 60_000 })

    // A wrong turn: the app notices, plans again from where the car is, and the car takes the new route.
    await page.getByRole('button', { name: 'Wrong turn' }).click()
    await expect(row(page, 'Reroutes')).toHaveText(/^[1-9]/, { timeout: 60_000 })
    await expect(status(page)).toContainText('car on the route', { timeout: 30_000 })

    if (byHand) {
      // Take over: drive on a block, turn at the next corner, then stop and skip the 90 s wait.
      await page.getByRole('button', { name: 'Drive ahead' }).click()
      await expect(status(page)).toContainText('car driven by hand')
      await page.getByRole('button', { name: 'Turn right at the next corner' }).click()
      await page.waitForTimeout(3000)
      await page.getByRole('button', { name: 'Stop' }).click()
      await expect(status(page)).toContainText('car stopped')
      await page.getByRole('button', { name: 'Skip 90 s' }).click()
    } else {
      // Park: after 90 s of sim time stopped (9 s at 10x), the app asks.
      await page.getByRole('button', { name: 'Stop' }).click()
    }
    await expect(app.getByRole('heading', { name: /^Parked on / })).toBeVisible({ timeout: 60_000 })
    await expect(status(page)).toContainText('Parked on…?')
    await app.getByRole('radiogroup', { name: 'Which side did you park on?' }).getByRole('radio').first().click()
    await app.getByRole('button', { name: 'Save spot' }).click()
    await expect(row(page, 'Spot saved')).toHaveText('yes', { timeout: 30_000 })
    await expect(row(page, 'Errors')).toHaveText('none')
  })
}

test('the production build has no simulator', async ({ request }) => {
  // The main e2e server (npm run build, as production builds it) runs one port below this project's.
  const prod = `http://localhost:${Number(process.env.E2E_PORT ?? 4173)}`
  const page = await request.get(`${prod}/app/sim.html`)
  expect(await page.text()).not.toContain('Drive simulator')
  const html = await (await request.get(`${prod}/app/`)).text()
  const main = html.match(/src="(\/app\/assets\/index-[^"]+\.js)"/)?.[1]
  expect(main).toBeTruthy()
  expect(await (await request.get(`${prod}${main}`)).text()).not.toContain('__dodgerSim')
})
