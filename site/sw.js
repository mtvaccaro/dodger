// The app used to live at the site root with its service worker here. It now lives at /app/ with its own
// worker, so this one clears the old caches, unregisters itself and reloads open pages onto the landing page.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (!key.startsWith('map-tiles')) await caches.delete(key)
      await self.registration.unregister()
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
    })(),
  )
})
