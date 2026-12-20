/**
 * The privacy note: what Dodger stores, where, and when it's deleted. Shown in the app (PrivacyNote.tsx, from
 * Settings and the home step of onboarding) and on the site (site/privacy/index.html), which must carry the same
 * text; tests/privacyNote.test.ts checks that it does. Every claim here is backed by code:
 * - phone: src/store/ (prefs in localStorage, spot, photos and history in IndexedDB), src/ui/device.ts
 * - push server: api/_lib/push.js (device record, 120-day expiry, spot cleared at the move-by time), api/push/
 * - calendar: api/ics.js (reminders ride in the link; nothing stored), src/engine/ics.ts (Google Calendar link)
 * - search: src/ui/geocode.ts (only the typed text and the coverage area go out), src/engine/places.ts
 * - usage data: src/ui/analytics.ts, site/mp.js, docs/tracking-plan.md (replays mask `.mp-mask`, the search box)
 * - questions: api/waitlist.js, api/_lib/notify.js
 * Change this when any of those change.
 */
export const PRIVACY_UPDATED = 'December 20, 2026'

export const PRIVACY_LEAD =
  'Your location stays on your phone. Dodger’s server keeps only what it needs to send reminders, and drops your spot once the move-by time passes. Dodger doesn’t sell your data.'

export type PrivacySection = { title: string; body: string[] }

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    title: 'On your phone',
    body: [
      'Your home pin, walk settings, parked spot, spot photos and move history are saved in this browser on this phone.',
      'Dodger uses GPS on the phone to plan drives and follow you along them. Your coordinates aren’t sent to Dodger’s server.',
      'All of it stays until you delete the Home Screen app or clear this site’s data in your browser.',
    ],
  },
  {
    title: 'Push reminders',
    body: [
      'When you turn on reminders, Dodger’s server keeps a random device id, your browser’s push address and your phone type. For the spot you saved it keeps the block’s name, your move-by time and the reminders’ times and text. No GPS coordinates and no address.',
      'The spot is cleared when you move the car or once the move-by time passes. The whole record is deleted when you turn off reminders, when your phone stops accepting Dodger’s notifications, or 120 days after you last open Dodger.',
      'Reminders are queued with QStash, which holds only the device id and which reminder to send. They reach your phone through Apple’s, Google’s or Mozilla’s push service, encrypted.',
    ],
  },
  {
    title: 'Calendar reminders',
    body: [
      'Reminders you add to a calendar live in that calendar. On iPhone the reminder text passes through dodger.nyc to build the calendar file and isn’t saved there. Google Calendar gets what you add with its link.',
    ],
  },
  {
    title: 'Address search',
    body: [
      'What you type into search goes to NYC GeoSearch, the city’s address search, and to Photon, a place search run by Komoot. Your location isn’t sent with it. Cross streets like 7th Ave & Union are matched on your phone.',
      'Map tiles come from OpenFreeMap. The weather in the 3D drive view comes from Open-Meteo, asked for the neighborhood, not your location.',
    ],
  },
  {
    title: 'Usage data',
    body: [
      'Dodger uses Mixpanel to see how the app and dodger.nyc get used and where people get stuck. It records events, like a route planned or a spot saved, and a replay of the screen, both tied to the random device id. Events carry no coordinates or addresses.',
      'Replays show what’s on screen, including block names. The map and the search box don’t appear in them. Mixpanel also gets your IP address, which it uses to estimate your city.',
      'Usage data stays in Mixpanel until it’s deleted.',
    ],
  },
  {
    title: 'Questions sent from dodger.nyc',
    body: [
      'A question you send from dodger.nyc is saved on Dodger’s server with your email, emailed to us and added to our task list in Notion so we can answer it. It stays until we delete it. Ask and we will.',
    ],
  },
  {
    title: 'Delete your data',
    body: [
      'Turn off reminders in Settings to delete the server record right away. Deleting the Home Screen app or clearing this site’s data removes everything on your phone and gives you a new device id.',
      'To delete usage data or a question you sent, email help@dodger.nyc with your device id.',
    ],
  },
]

export const PRIVACY_EMAIL = 'help@dodger.nyc'
