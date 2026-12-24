import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'
import { mockGps } from './scripts/dev/mockGps.ts'
import { aspPage } from './scripts/dev/aspPage.ts'
import { execSync } from 'node:child_process'
import { relative } from 'node:path'

/** Which build is running, for the Note tool: the commit and when it was built. */
const gitSha = (() => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'unknown'
  }
})()

export default defineConfig(({ command }) => {
  /**
   * The drive simulator (sim.html, src/dev/sim/): on the dev server, Vercel preview builds and `DODGER_SIM=1` builds
   * (the e2e sim run). Never in a production build: there `__SIM__` is false and its hooks compile away.
   */
  /**
   * The iOS app (Capacitor, `npm run build:ios`, docs/native-ios.md): served from the app's own files at the root, with
   * no service worker, into dist-native/. Never set for the web build or on Vercel.
   */
  const native = process.env.DODGER_NATIVE === '1'
  const sim = !native && (command === 'serve' || process.env.DODGER_SIM === '1' || process.env.VERCEL_ENV === 'preview')
  return {
    // The app lives at /app/; the landing page (site/) is copied to the site root by `npm run build`.
    base: native ? '/' : '/app/',
    define: {
      __BUILD__: JSON.stringify(`${gitSha} ${new Date().toISOString().slice(0, 16)}Z`),
      __SIM__: JSON.stringify(sim),
      __NATIVE__: JSON.stringify(native),
    },
    build: {
      outDir: native ? 'dist-native' : 'dist/app',
      ...(sim && command === 'build' ? { rollupOptions: { input: { main: 'index.html', sim: 'sim.html' } } } : {}),
    },
    plugins: [
      react(),
      mockGps(),
      aspPage(),
      // WKWebView runs no service worker for the app's own files, so the native build goes without one.
      !native && VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'badge-96.png'],
        manifest: {
          name: 'Dodger',
          short_name: 'Dodger',
          description: 'Sweep Park Slope for the longest ticket-free parking.',
          theme_color: '#080d12',
          background_color: '#080d12',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/app/',
          scope: '/app/',
          id: '/app/',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,json,png}'],
          // Street data, the 3D scene and suspected camera sites load as tiles around the car and home (src/data/tileStore.ts): coverage.json is
          // precached, and each tile is cached as it's fetched (below), so the streets you've used work offline. While the
          // coverage is small, the bundle of every tile (tiles/all-*.json) is precached instead.
          // The WebAssembly AAC encoder (src/ui/lapVideo.ts) is only fetched by browsers without their own, to add sound
          // to a Victory Lap video, so it isn't worth 1 MB on every phone.
          globIgnores: ['data/tiles/[0-9]*', 'data/scene/**', 'data/cameras/**', 'assets/mediabunny-aac-encoder-*'],
          // Push and notification-click handlers (public/push-sw.js), added to the generated service worker.
          importScripts: ['push-sw.js'],
          // The API lives on the same origin; never answer it from the app shell.
          navigateFallbackDenylist: [/^\/api\//],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          clientsClaim: true,
          skipWaiting: true,
          // Keep map style, fonts and tiles you've seen, so the map still draws with no signal.
          runtimeCaching: [
            // Which tiles exist: fresh when online, the last copy offline.
            {
              urlPattern: ({ url }) => url.pathname.endsWith('/data/coverage.json'),
              handler: 'NetworkFirst',
              options: { cacheName: 'dodger-coverage', networkTimeoutSeconds: 4 },
            },
            // Tile files are named by their content, so a cached one never goes stale.
            {
              urlPattern: ({ url }) => /\/data\/(tiles|scene|cameras)\//.test(url.pathname),
              handler: 'CacheFirst',
              options: { cacheName: 'dodger-tiles', expiration: { maxEntries: 600 } },
            },
            // Gabarito, the brand font: keep the stylesheet fresh and the font files once fetched, so offline reloads keep it.
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
              handler: 'StaleWhileRevalidate',
              options: { cacheName: 'google-fonts-css' },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts',
                cacheableResponse: { statuses: [0, 200] },
                expiration: { maxEntries: 20, maxAgeSeconds: 365 * 24 * 3600 },
              },
            },
            {
              urlPattern: /^https:\/\/tiles\.openfreemap\.org\//,
              handler: 'StaleWhileRevalidate',
              options: { cacheName: 'map-tiles', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 24 * 3600 } },
            },
          ],
        },
      }),
    ],
    server: {
      host: true,
      // Other sessions' worktrees sit under .claude/worktrees; their edits shouldn't reload this server. Relative to the
      // folder the server runs in, so a server inside a worktree still sees its own files.
      watch: { ignored: (p: string) => relative(process.cwd(), p).includes('.claude/worktrees') },
    },
    optimizeDeps: { exclude: ['maplibre-gl'] },
    worker: { format: 'es' },
    test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts'] },
  }
})
