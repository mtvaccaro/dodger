import { writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/**
 * The drive simulator against a DODGER_SIM=1 build (playwright.config.ts). In two boroughs: tap a neighborhood on the
 * remote (sim.html), and Dodger opens in its own tab with the car parked on a random block there. Find a spot and
 * Start driving are tapped in the app, as a driver would, and the car drives the route at 10x. A wrong turn from the
 * remote makes the app reroute. In Astoria the driver taps Parked here in the app; on the Upper West Side the car is
 * driven by hand and parked from the remote until the app asks "Parked on…?". Save spot ends both. The sim's clock starts Tuesday 2027-01-05 at
 * 8:00 AM, the same as the other e2e tests.
 */

const status = (page: Page) => page.locator('#status')
const row = (page: Page, name: string) => page.locator(`#summary dt:text-is("${name}") + dd`)

// A failed drive keeps the app's own log (what it planned, rerouted, noticed) in the report.
test.afterEach(async ({ context }, info) => {
  if (info.status === info.expectedStatus) return
  for (const p of context.pages()) {
    const events = await p.evaluate(() => (window as { __dodgerSim?: { events: unknown[] } }).__dodgerSim?.events).catch(() => null)
    if (!events) continue
    const path = info.outputPath('sim-events.json')
    writeFileSync(path, JSON.stringify(events, null, 1))
    await info.attach('sim-events.json', { path, contentType: 'application/json' })
  }
})

for (const [borough, place, byHand] of [
  ['Queens', 'Astoria', false],
  ['Manhattan', 'Upper West Side', true],
] as const) {
  test(`simulated drive in ${place}: route, wrong turn, reroute, ${byHand ? 'by hand, Parked on' : 'Parked here'}, Save spot`, async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000)
    // The preset's own car and home, not a random pair: the same drive every run.
    await page.goto('/app/sim.html?fixed')
    await page.locator('#speed').selectOption('10')
    const opened = context.waitForEvent('page')
    await page.getByRole('link', { name: `${borough} ${place}` }).click()
    const app = await opened
    // The app tab is the app alone: none of the simulator shows in it.
    await expect(app).toHaveURL(/\/app\/\?sim=1/)
    await expect(app.locator('#presets, #controls')).toHaveCount(0)

    // The car is saved, then the driver plans the route and starts the drive; the car drives it by itself.
    await expect(status(page)).toContainText('Parked:', { timeout: 60_000 })
    // The route preview needs the map's style loaded; tapped before that, Find a spot goes straight to the drive
    // (Home.tsx, findParking). Let the map load first, and take either path if it's still slow.
    await app.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
    await app.getByRole('button', { name: 'Find a spot' }).click()
    const start = app.getByRole('button', { name: 'Start driving' })
    await expect(start.or(app.getByRole('button', { name: 'Parked here' }))).toBeVisible({ timeout: 60_000 })
    if (await start.isVisible()) await start.click()
    await expect(row(page, 'First route')).toContainText('blocks', { timeout: 90_000 })
    await expect(status(page)).toHaveText(/Driving · car on the route · [1-9]\d{2,} of/, { timeout: 60_000 })
    // Spoken guidance (DODGER-258): the drive says its first line (a turn or the block ahead) as the car drives.
    await expect
      .poll(
        () =>
          app.evaluate(
            () =>
              (window as { __dodgerSim?: { events: { type: string }[] } }).__dodgerSim?.events.filter(
                (e) => e.type === 'voice',
              ).length ?? 0,
          ),
        { timeout: 60_000 },
      )
      .toBeGreaterThan(0)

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
      await expect(app.getByRole('heading', { name: /^Parked on / })).toBeVisible({ timeout: 60_000 })
      await expect(status(page)).toContainText('Parked on…?')
    } else {
      // The driver parks on a block of the route: the car waits while Save spot is open.
      await app.getByRole('button', { name: 'Parked here' }).click()
      await expect(status(page)).toContainText('Save spot is open')
    }
    const sides = app.getByRole('radiogroup', { name: 'Which side did you park on?' })
    if (await sides.isVisible()) await sides.getByRole('radio').first().click()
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
