import { defineConfig, devices } from '@playwright/test'

// E2E_PORT lets parallel checkouts run their own preview server.
const port = Number(process.env.E2E_PORT ?? 4173)

const shared = {
  baseURL: `http://localhost:${port}`,
  timezoneId: 'America/New_York',
  geolocation: { longitude: -73.9787, latitude: 40.6752 }, // 6th Ave near Union St
  permissions: ['geolocation'],
  serviceWorkers: 'allow' as const,
}

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  // Several steps wait on real work: parsing the street tiles around a point (megabytes of JSON, on the page and again
  // in the router worker) and planning routes. That takes a second or two alone and well over 5 s on a loaded machine
  // (other checkouts running their suites), so assertions wait up to 15 s. One that should fail still fails, only later.
  expect: { timeout: 15_000 },
  // Each test is CPU-heavy (WebGL drawn in software for the 3D drive, tile parsing), so more workers than this slow
  // every test down instead of finishing sooner. E2E_WORKERS overrides it.
  workers: Number(process.env.E2E_WORKERS) || 3,
  projects: [
    // The end-to-end smoke run, in Chromium at iPhone size.
    { name: 'smoke', testMatch: 'smoke.spec.ts', use: { ...devices['iPhone 13'], browserName: 'chromium', ...shared } },
    // The Sunday device checks a browser can cover (e2e/devices.spec.ts): WebKit as iPhone Safari (iOS 17.5, so
    // push is new enough and only the Home Screen is missing), and Chromium as Android Chrome on a Pixel.
    { name: 'iphone-safari', testMatch: 'devices.spec.ts', use: { ...devices['iPhone 15'], ...shared } },
    { name: 'android-chrome', testMatch: 'devices.spec.ts', use: { ...devices['Pixel 7'], ...shared } },
    // Accounts with /api faked in the browser (e2e/accounts.spec.ts).
    { name: 'accounts', testMatch: 'accounts.spec.ts', use: { ...devices['Pixel 7'], ...shared } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
