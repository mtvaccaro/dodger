# Beta device test checklist

Only what needs a real phone. Everything a browser can check runs in `npm run e2e` (see the end of this page).

Run against https://dodger.nyc/app/. First, `curl -s https://dodger.nyc/api/push/subscribe` should return `{"key":"…"}`; a 503 lists the missing env vars. The Upstash console shows device records (`dev:<id>`), and QStash's Messages tab shows queued reminders with their times.

Live ASP status: `curl -s https://dodger.nyc/api/asp` should return `{"checkedAt":"…","suspended":[…]}` with `checkedAt` less than 30 minutes old (any time from 5 AM to midnight New York time), and QStash's Messages tab should show the next `/api/asp/poll` queued for the coming half hour. A 503 means Redis isn't configured; a `checkedAt` of null or hours old means the poll chain stopped, so run `curl -H "Authorization: Bearer $CRON_SECRET" https://dodger.nyc/api/asp/poll` to restart it.

## iPhone (Safari, iOS 16.4 or later)

1. In Safari: Share (on iOS 26, ••• first) → Add to Home Screen → Add.
   Expect: the icon is the yellow Dodger mark, not a screenshot.
2. Open Dodger from the Home Screen.
   Expect: full screen with no Safari bars; Welcome starts fresh (setup in Safari doesn't carry over) and the install guide doesn't appear.
3. Save a spot → Turn on reminders → Allow at the iOS prompt.
   Expect: the toast says "Reminders on"; within a few seconds a notification says "Reminders are on. The first one comes …".
4. Swipe Dodger closed. Save a spot on a block whose sweep is within the hour, or check QStash for the scheduled times.
   Expect: the 45- and 10-minute reminders arrive with the app closed. They have no action buttons (iPhone). Tapping the 45-minute one opens Dodger on the route.
5. Moved the car → No ticket, then save a different spot.
   Expect: QStash shows the old spot's messages cancelled and new ones at the new move time; nothing arrives at the old times.
6. In the installed app: Reminders → Add to calendar.
   Expect: iOS shows the events with Add All. If the sheet is blank or nothing happens, note it; the fallback is to add from Safari.

## Android (Chrome)

7. Save a spot, then tap Install Dodger on the parked card. Chrome may only offer it on the second visit.
   Expect: Chrome's own install dialog, not the mini-infobar; Dodger opens from its icon full screen.
8. Turn on reminders → Allow.
   Expect: the test notification arrives within seconds.
9. Wait for a reminder (or save on a block whose sweep is soon).
   Expect: it shows I moved it and Snooze 10 min. Snooze brings it back in about 10 minutes; I moved it opens Dodger on "Did you get a ticket?".
10. On a second phone or after clearing site data, tap Turn on reminders → Don't allow.
    Expect: the toast says "Reminders off"; Reminders shows "Notifications are off for Dodger" with Android's steps.

## In the car (either phone)

11. Find a spot → Start driving, and drive the route.
    Expect: Dodger asks for location in its own sheet before the system prompt. The car's dot follows the road, the turn banner counts down and moves to the next turn, and the 3D view stays on the street you're on.
12. Park on a route block and sit for 90 seconds (or get out and walk away).
    Expect: "Parked on X?" opens with that block picked and the side left for you. Save spot plays the Victory Lap.
13. Close Dodger mid-drive and open it again 10 minutes later.
    Expect: "Did you park on X?".

## Covered by `npm run e2e`

`e2e/devices.spec.ts` runs against the production build in WebKit at iPhone size (Safari stand-in) and Chromium on a Pixel 7 (Android Chrome):

- First run: the iPhone Home Screen guide with Safari's steps, Continue in browser staying skipped after a reload, no guide when opened from the Home Screen, and no install gate on Android.
- Install prerequisites: the manifest (standalone, `/app/` scope), every icon, the Apple touch icon and the service worker are served.
- Reminders ask: iPhone in the browser gets the calendar version. On Android, Don't allow leads to Reminders off, "Notifications are off for Dodger" and the Google Calendar or other calendar choice, and Use my calendar instead never opens the system prompt.
- Parked card and tab bar: the move time, Find a spot above the tab bar without scrolling, no sideways scroll, each tab, the bar hidden on the full map, the route preview and the drive, and the spot surviving a reload.
- Offline: reload with no network after one visit, then plan and start a drive.
- Location denied: no dead end on Where's your car? (map pick, then "Location is off for Dodger" with Safari's or Chrome's steps) or on Find a spot.
- Other browsers: Chrome, Firefox and Edge on iPhone get their own steps and the Safari hint; Chrome on iOS 16.1 is sent to Safari; Instagram and Gmail on iPhone and Instagram on Android say to open Dodger in Safari or Chrome, with Copy the link.

## Known limitations for the beta

- Clearing Safari or site data (or deleting the Home Screen app) makes a new device id: reminders must be turned on again.
- iPhone notifications have no action buttons; a tap opens the right screen.
- Reminders more than 6.5 days out wait for the daily cron (09:00 UTC) to be handed to QStash.
- Funnel events go to Mixpanel only once `VITE_MIXPANEL_TOKEN` is set at build time.
