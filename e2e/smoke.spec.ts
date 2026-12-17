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
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('radio', { name: 'SUV' }).click()
  await page.getByRole('button', { name: 'Done' }).click()

  // Plan a Max Runway sweep from the simulated GPS position, then step through it.
  await page.getByRole('button', { name: 'Plan my drive' }).click()
  await expect(page.getByText(/Stop 1 of \d+/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Full, next block' }).click()
  await expect(page.getByText(/Stop 2 of \d+/)).toBeVisible()
  await page.getByRole('button', { name: 'All stops' }).click()
  await expect(page.locator('.stops li.current')).toContainText('2')
  await page.locator('.stops li').first().click()
  await expect(page.getByText(/Stop 1 of \d+/)).toBeVisible()

  // Park where GPS says the car is.
  await page.getByRole('button', { name: 'I parked here' }).click()
  await expect(page.getByRole('heading', { name: /Parked on/ })).toBeVisible()
  await page.getByRole('button', { name: 'Save spot' }).click()
  // Wait for the parked card, not the "Move by" preview on the confirmation sheet.
  await expect(page.getByRole('button', { name: 'I moved the car' })).toBeVisible()
  await expect(page.locator('.big-line')).toHaveText(/Move by|No restriction|No sign data/)

  // Reminders export as a calendar file with one alerting event per remaining stage.
  const reminderButton = page.getByRole('button', { name: 'Add reminders to calendar' })
  if (await reminderButton.isVisible()) {
    const [download] = await Promise.all([page.waitForEvent('download'), reminderButton.click()])
    const ics = readFileSync((await download.path())!, 'utf8')
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics.match(/BEGIN:VALARM/g)?.length).toBeGreaterThanOrEqual(1)
  }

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
  await expect(page.getByRole('button', { name: 'Plan my drive' })).toBeVisible()
  await page.waitForTimeout(2000) // let the controlled page cache map tiles

  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Plan my drive' }).click()
  await expect(page.getByText(/Stop 1 of \d+/)).toBeVisible({ timeout: 15_000 })
})
