import { expect, test, type Page } from '@playwright/test'

/**
 * The drive simulator against a DODGER_SIM=1 build (playwright.config.ts). In two boroughs: tap a neighborhood on the
 * controller (sim.html), and Dodger opens in its own tab with the car parked there, finds a spot, starts the drive and
 * drives it at 10x. A wrong turn from the controller makes the app reroute; Park here stops the car until the app asks
 * "Parked on…?", and Save spot is tapped in the app, as a driver would. The sim's clock starts Tuesday 2027-01-05 at
 * 8:00 AM, the same as the other e2e tests.
 */

const status = (page: Page) => page.locator('#status')
const row = (page: Page, name: string) => page.locator(`#summary dt:text-is("${name}") + dd`)

// Astoria parks by waiting out the app's 90 s; the Upper West Side is driven by hand from the reroute on, and skips the wait.
for (const [borough, place, byHand] of [
  ['Queens', 'Astoria', false],
  ['Manhattan', 'Upper West Side', true],
] as const) {
  test(`simulated drive in ${place}: route, wrong turn, reroute, ${byHand ? 'by hand, ' : ''}Parked on, Save spot`, async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000)
    await page.goto('/app/sim.html')
    await page.locator('#speed').selectOption('10')
    const opened = context.waitForEvent('page')
    await page.getByRole('link', { name: `${borough} ${place}` }).click()
    const app = await opened
    // The app tab is the app alone: none of the simulator shows in it.
    await expect(app).toHaveURL(/\/app\/\?sim=1/)
    await expect(app.locator('#presets, #controls')).toHaveCount(0)

    // By itself: the car is saved, Find a spot, the route reveal, Start driving, then it drives the route.
    await expect(row(page, 'First route')).toContainText('blocks', { timeout: 90_000 })
    await expect(status(page)).toHaveText(/Driving · car on the route · [1-9]\d{2,} of/, { timeout: 60_000 })

    // A wrong turn: the app notices, plans again from where the car is, and the car takes the new route.
    await page.getByRole('button', { name: 'Wrong turn' }).click()
    await expect(row(page, 'Reroutes')).toHaveText(/^[1-9]/, { timeout: 60_000 })
    await expect(status(page)).toContainText('car on the route', { timeout: 30_000 })

    if (byHand) {
      // Take over: drive on a block, turn at the next corner, then park and skip the 90 s wait.
      await page.locator('#advanced summary').click()
      await page.getByRole('button', { name: 'Drive ahead' }).click()
      await expect(status(page)).toContainText('car driven by hand')
      await page.getByRole('button', { name: 'Turn right at the next corner' }).click()
      await page.waitForTimeout(3000)
      await page.getByRole('button', { name: 'Park here' }).click()
      await expect(status(page)).toContainText('car stopped')
      await page.getByRole('button', { name: 'Skip 90 s' }).click()
    } else {
      // Park: after 90 s of sim time stopped (9 s at 10x), the app asks.
      await page.getByRole('button', { name: 'Park here' }).click()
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
