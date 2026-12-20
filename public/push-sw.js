/* Push handlers, loaded into the Workbox service worker with importScripts (see vite.config.ts). */

self.addEventListener('push', (event) => {
  let d = {}
  try {
    d = event.data ? event.data.json() : {}
  } catch {
    d = { body: event.data ? event.data.text() : '' }
  }
  const options = {
    body: d.body || '',
    tag: d.tag || 'dodger',
    renotify: true,
    icon: '/app/icon-192.png',
    badge: '/app/badge-96.png',
    timestamp: Date.now(),
    data: { url: d.url || '/app/', kind: d.kind || null, deviceId: d.deviceId || null, version: d.version || null },
  }
  // Buttons show on Android and desktop Chrome. iPhone ignores them, so a tap on the notification itself always
  // does the main job (opens the right screen).
  // The last reminder comes 10 minutes before the deadline, so snoozing it would land on the ticket time.
  if (d.actions) {
    options.actions = [
      { action: 'moved', title: 'I moved the car' },
      ...(d.kind === 'now' ? [] : [{ action: 'snooze', title: 'Snooze 10 min' }]),
    ]
  }
  event.waitUntil(Promise.all([self.registration.showNotification(d.title || 'Dodger', options), received(d)]))
})

/** Count the delivery in Mixpanel, under the same anonymous device id the app uses. Never blocks the notification. */
function received(d) {
  if (!d.mp || !d.deviceId) return Promise.resolve()
  const properties = {
    token: d.mp,
    distinct_id: d.deviceId,
    time: Date.now(),
    $insert_id: self.crypto.randomUUID(),
    reminder_type: d.kind === 'test' ? 'test' : 'push',
    kind: d.kind || null,
  }
  return fetch('https://api-js.mixpanel.com/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
    body: JSON.stringify([{ event: 'reminder_received', properties }]),
  }).catch(() => {})
}

async function openApp(url) {
  const target = new URL(url, self.location.origin)
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  for (const c of all) {
    if (new URL(c.url).pathname.startsWith('/app/')) {
      await c.focus()
      return c.navigate ? c.navigate(target.href) : c.postMessage({ type: 'open', url: target.href })
    }
  }
  return self.clients.openWindow(target.href)
}

self.addEventListener('notificationclick', (event) => {
  const n = event.notification
  const data = n.data || {}
  n.close()
  const mark = (u, extra) => {
    const url = new URL(u, self.location.origin)
    url.searchParams.set('from', 'push')
    if (data.kind) url.searchParams.set('kind', data.kind)
    if (extra) url.searchParams.set('action', extra)
    return url.href
  }
  if (event.action === 'snooze' && data.deviceId) {
    event.waitUntil(
      fetch('/api/push/snooze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: data.deviceId, version: data.version, kind: data.kind }),
      }).catch(() => {}),
    )
    return
  }
  if (event.action === 'moved') {
    event.waitUntil(openApp(mark('/app/', 'moved')))
    return
  }
  event.waitUntil(openApp(mark(data.url || '/app/')))
})
