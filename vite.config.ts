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
      includeAssets: ['favicon.svg'],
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
        icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,json}'],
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
