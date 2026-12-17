import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

test('onboard, plan a sweep, park, export reminders, move, see stats', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Where do you live?' })).toBeVisible()

  // Drop the home pin in the middle of the map.
  const map = page.locator('.map')
  const box = (await map.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { name: 'How far will you walk?' })).toBeVisible()
  // The zones are rings on the map; each handle also takes the arrow keys.
  const green = page.getByRole('slider', { name: 'Green walk' })
  await green.focus()
  await page.keyboard.press('ArrowRight')
  await expect(green).toHaveAttribute('aria-valuenow', '6')
  await page.keyboard.press('ArrowLeft')
  await expect(green).toHaveAttribute('aria-valuenow', '5')
  // Exceptions: drag across squares to mark them.
  await page.getByRole('radio', { name: 'Mark areas' }).click()
  // It starts from suggested squares (busy avenues out, the park edge in).
  await expect(page.locator('.paint-count')).toContainText('Suggested')
  await expect(page.locator('.paint-count')).toContainText(/never/)
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height / 3)
  await page.mouse.down()
  for (let i = 1; i <= 20; i++) await page.mouse.move(box.x + box.width * (0.15 + 0.035 * i), box.y + box.height / 3)
  await page.mouse.up()
  await expect(page.getByRole('button', { name: 'Back to suggested' })).toBeVisible()
  // Tap a square to mark it; tap it again to clear it.
  const count = page.locator('.paint-count > :first-child')
  const before = await count.textContent()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.22)
  await expect(count).not.toHaveText(before!)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.22)
  await expect(count).toHaveText(before!)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.getByRole('radio', { name: 'By walk time' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('radio', { name: 'SUV' }).click()
  await page.getByRole('button', { name: 'Done' }).click()

  // Plan a Max Runway sweep from the simulated GPS position, then step through it.
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await expect(page.getByRole('button', { name: /^Stop 1\b/ })).toBeVisible({ timeout: 15_000 })
  // Stops advance as you drive past them; the list jumps to any of them.
  await page.getByRole('button', { name: /^Stop 1\b/ }).click()
  await page.locator('.stops li').nth(1).click()
  await expect(page.getByRole('button', { name: /^Stop 2\b/ })).toBeVisible()
  // The drive is a short stretch; from its last stop, plan the next one.
  await page.getByRole('button', { name: /^Stop 2\b/ }).click()
  await page.locator('.stops li').last().click()
  await page.getByRole('button', { name: 'Extend route' }).click()
  await expect(page.getByRole('button', { name: /^Stop 1\b/ })).toBeVisible({ timeout: 15_000 })
  // The whole drive, on and off.
  await page.getByRole('switch', { name: 'Full route' }).click()
  await expect(page.getByRole('switch', { name: 'Full route' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('switch', { name: 'Full route' }).click()
  await expect(page.getByRole('switch', { name: 'Full route' })).toHaveAttribute('aria-checked', 'false')

  // Park where GPS says the car is.
  await page.getByRole('button', { name: 'Parked here' }).click()
  await expect(page.getByRole('heading', { name: /Parked on/ })).toBeVisible()
  await page.getByRole('button', { name: 'Save spot' }).click()
  // Wait for the parked card, not the "Move by" preview on the confirmation sheet.
  await expect(page.getByRole('button', { name: 'I moved the car' })).toBeVisible()
  await expect(page.locator('.countdown')).toContainText(/Move in|Good for/)
  await expect(page.getByRole('button', { name: 'Find a spot' })).toBeVisible()

  // Find a spot goes straight to a drive; Options in the drive changes the choices and plans again.
  await page.getByRole('button', { name: 'Find a spot' }).click()
  await expect(page.getByRole('button', { name: /^Stop 1\b/ })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Route options' }).click()
  await page.getByRole('radio', { name: /Close to home/ }).click()
  await page.getByRole('button', { name: 'New route' }).click()
  await expect(page.getByRole('button', { name: /^Stop 1\b/ })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'End drive' }).click()

  // Alerts: reminders export as a calendar file with one alerting event per remaining stage.
  await page.getByRole('button', { name: /Manage alerts/ }).click()
  const calendar = page.getByRole('button', { name: 'Add to my calendar' })
  if (await calendar.isEnabled()) {
    const [download] = await Promise.all([page.waitForEvent('download'), calendar.click()])
    const ics = readFileSync((await download.path())!, 'utf8')
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics.match(/BEGIN:VALARM/g)?.length).toBeGreaterThanOrEqual(1)
    await expect(page.getByRole('button', { name: 'Added to calendar' })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Done' }).click()

  // The parked car survives a reload (IndexedDB).
  await page.reload()
  await expect(page.getByRole('button', { name: 'I moved the car' })).toBeVisible()

  await page.getByRole('button', { name: 'I moved the car' }).click()
  await page.getByRole('button', { name: 'No ticket' }).click()
  await page.getByRole('button', { name: /1-move zero-ticket streak/ }).click()
  await expect(page.getByRole('heading', { name: 'Your parking record' })).toBeVisible()
  await expect(page.getByText('MVP blocks')).toBeVisible()
})

test('works offline after the first visit', async ({ page, context }) => {
  await page.goto('/')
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
          carSize: 'sedan',
          rightSidePreferred: false,
          schoolHolidays: true,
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
  await expect(page.getByRole('button', { name: /^Stop 1\b/ })).toBeVisible({ timeout: 15_000 })
})
