import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'
import { mockGps } from './scripts/dev/mockGps.ts'

export default defineConfig({
  // The app lives at /app/; the landing page (site/) is copied to the site root by `npm run build`.
  base: '/app/',
  build: { outDir: 'dist/app' },
  plugins: [
    react(),
    mockGps(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icon-180.png', 'badge-96.png'],
      manifest: {
        name: 'Dodger',
        short_name: 'Dodger',
        description: 'Sweep Park Slope for the longest ticket-free parking.',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/app/',
        scope: '/app/',
        id: '/app/',
        icons: [
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,json,png}'],
        // Push and notification-click handlers (public/push-sw.js), added to the generated service worker.
        importScripts: ['push-sw.js'],
        // The API lives on the same origin; never answer it from the app shell.
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        clientsClaim: true,
        skipWaiting: true,
        // Keep map style, fonts and tiles you've seen, so the map still draws with no signal.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 24 * 3600 } },
          },
        ],
      },
    }),
  ],
  server: { host: true },
  optimizeDeps: { exclude: ['maplibre-gl'] },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts'] },
})
