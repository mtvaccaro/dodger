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
