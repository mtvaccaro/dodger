/**
 * The privacy note: what Dodger stores today, where, and when it's deleted. Shown in the app (PrivacyNote.tsx, from
 * Settings and the home step of onboarding) and on the site (site/privacy/index.html, made from this file by
 * scripts/site/privacy-page.mjs; tests/privacyNote.test.ts checks they match).
 *
 * Describe what the code does now, in the present tense, and make no promises about the future: no "never" or
 * "won't". Every claim is backed by code:
 * - phone: src/store/ (prefs in localStorage, spot, photos and history in IndexedDB), src/ui/device.ts
 * - server: api/_lib/push.js (device record, 120-day expiry, spot cleared at the move-by time), api/push/,
 *   api/_lib/account.js and src/store/sync.ts (account: prefs, car, history; photos and live status stay on the phone),
 *   api/_lib/auth.js (email, sessions, codes sent through Resend),
 *   api/waitlist.js and api/_lib/notify.js (questions), api/feedback.js (feedback), api/sign-photo.js and
 *   src/ui/signPhotoUpload.ts and signPhotoPrep.ts (sign photos, opt-in: prefs.signPhotoShare)
 * - shared: src/ui/geocode.ts (only the typed text and the coverage area go out), src/drive3d/atmosphere.ts (fixed
 *   point), api/ics.js (nothing stored), src/engine/ics.ts, src/ui/analytics.ts and site/mp.js (replays mask
 *   `.mp-mask`, the search box), docs/tracking-plan.md
 * Change this when any of those change, and move PRIVACY_UPDATED.
 */
export const PRIVACY_UPDATED = 'December 21, 2026'

export const PRIVACY_HEADLINE = 'Where your data lives'

export const PRIVACY_LEAD = 'This is how Dodger works today. We’ll update this note when that changes.'

/** One line of a card's details; `name` is set in bold before the text. */
export type PrivacyDetail = { name?: string; text: string }

export type PrivacyCard = {
  id: 'phone' | 'server' | 'shared'
  title: string
  /** The one line shown before the card is opened. */
  summary: string
  details: PrivacyDetail[]
}

export const PRIVACY_CARDS: PrivacyCard[] = [
  {
    id: 'phone',
    title: 'On your phone',
    summary: 'Your home pin, parked spot, sign photos and move history.',
    details: [
      {
        text: 'Your home pin, walk settings, parked spot, sign photos and move history are saved in this browser on this phone.',
      },
      {
        text: 'Dodger uses GPS on the phone to plan drives and follow you along them. It doesn’t send your GPS track to its server. Signed in, the spots you save go to your account, with their location.',
      },
      { text: 'All of it stays until you delete the Home Screen app or clear this site’s data in your browser.' },
    ],
  },
  {
    id: 'server',
    title: 'On Dodger’s server',
    summary: 'Your account if you sign in, what reminders need, and messages you send us.',
    details: [
      {
        name: 'Your account',
        text: 'When you sign in, the server keeps your email, your home pin and walk settings, your reminder settings, your parked spot with its location and move-by time, and your move history. Sign photos stay on the phone unless you choose to send them. Delete account, in the You tab, deletes your account and all of this right away.',
      },
      {
        name: 'Reminders',
        text: 'When reminders are on, the server keeps a random device ID, your browser’s push address and your phone type. For a saved spot it keeps the block’s name, your move-by time and the reminders’ times and text. It doesn’t keep GPS coordinates or an address. When you’re signed in, the device is listed under your account, so moving the car on one phone cancels the other phones’ reminders for it.',
      },
      {
        name: 'When it’s deleted',
        text: 'The spot is cleared when you move the car or when the move-by time passes. The whole record is deleted when you turn off reminders, when your phone stops accepting Dodger’s notifications, or 120 days after you last open Dodger.',
      },
      {
        name: 'Questions',
        text: 'A question you send from dodger.nyc is kept with your email, emailed to us and added to our task list in Notion. It stays until we delete it.',
      },
      {
        name: 'Sign photos',
        text: 'A sign photo is sent only if you turn on Send this photo to Dodger when you save a spot, or Send sign photos to Dodger in You → Privacy. The phone shrinks the photo and removes its location and camera details first. It’s stored with the block, the side, the rules Dodger showed and the hour you saved the spot, so we can check our sign data. It doesn’t include GPS coordinates or your device ID. It stays until we delete it.',
      },
      {
        name: 'Feedback',
        text: 'Feedback you send from the You tab is kept with any screenshot you add, the app version, your phone type and the block you’re parked on, and added to our task list in Notion. It doesn’t include GPS coordinates. It stays until we delete it.',
      },
    ],
  },
  {
    id: 'shared',
    title: 'Shared with',
    summary: 'Search, maps, reminder delivery and usage analytics.',
    details: [
      {
        name: 'Address search',
        text: 'What you type goes to NYC GeoSearch and to Photon, run by Komoot, without your location. Cross streets like 7th Ave & Union are matched on the phone.',
      },
      {
        name: 'Maps and weather',
        text: 'Map tiles come from OpenFreeMap. Weather in the 3D drive view comes from Open-Meteo, for the neighborhood.',
      },
      {
        name: 'Reminders',
        text: 'QStash queues each reminder with only the device ID. Apple, Google or Mozilla deliver it to your phone, encrypted. Calendar reminders live in your calendar; on iPhone their text passes through dodger.nyc to make the file and isn’t kept.',
      },
      {
        name: 'Sign-in codes',
        text: 'Your email goes to Resend, which sends the sign-in code.',
      },
      {
        name: 'Usage analytics',
        text: 'Mixpanel records events, like a route planned or a spot saved, and a replay of the screen, tied to the device ID, and to your account’s user ID when you’re signed in. Events don’t include coordinates or addresses, and replays leave out the map and the search box. Mixpanel also gets your IP address, which it uses to estimate your city. Data stays there until it’s deleted.',
      },
    ],
  },
]

export const PRIVACY_EMAIL = 'hello@dodger.nyc'

export const PRIVACY_ID_TITLE = 'Your device ID'

export const PRIVACY_ID_HELP = `To delete usage data or a question you sent, email ${PRIVACY_EMAIL} with this ID. Turn off reminders to delete the server record.`
