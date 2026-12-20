# Beta device test checklist (Sunday 2026-12-20)

Run against the production deploy at https://dodger.nyc/app/ after Upstash Redis and QStash are connected. Before you start, `curl -s https://dodger.nyc/api/push/subscribe` should return `{"key":"…"}`. A 503 means an env var is missing; the response lists which.

Useful while testing: the Upstash console shows each device record (`dev:<id>`) and QStash's Messages tab lists queued reminders with their delivery times.

## 1. iPhone in Safari (iOS 16.4 or later)

- [ ] Open https://dodger.nyc/app/ in Safari. The first screen is "Put Dodger on your Home Screen" with three steps.
- [ ] Follow them: Share (or ••• then Share on iOS 26) → Add to Home Screen → Add. The icon is the yellow Dodger mark, not a screenshot.
- [ ] Open Dodger from the Home Screen. Onboarding starts fresh with "Where do you park most nights?" and no install screen.
- [ ] Finish onboarding, then Already parked? Save the spot → tap your block → the save sheet says "Always check the sign at the curb."
- [ ] Save spot. A full screen says "Spot saved. Move by …" and "Get reminded before the sweep", with Turn on reminders, Use my calendar instead and Not now.
- [ ] Turn on reminders → iOS permission prompt → Allow.
- [ ] A toast says "Spot saved · Move by … · Reminders on" and goes away by itself. Tapping it opens Reminders.
- [ ] Within a few seconds a notification arrives: "Reminders are on. The first one comes …".
- [ ] Swipe Dodger closed. Long-press the test notification: there are no action buttons (expected on iPhone). Tap it: Dodger opens.
- [ ] Parked card badge says "Reminders on".
- [ ] Find a spot → drive → Parked here → Save spot. No ask this time (push is already on); the Victory Lap plays straight away, then the toast. "Replay your lap" on the parked card plays it again. A spot saved with Already parked? gets no lap.
- [ ] Settings (gear) → Reminders: switch off "10 minutes before"; the "Next:" line drops it, and QStash has no message for it. Turn off reminders → the next Save spot asks nothing and the toast says "Reminders off".
- [ ] Reminders arrive with the app closed. To check without waiting days, save a spot on a block whose sweep is soon (the 45- and 10-minute reminders), or check the QStash Messages tab for the scheduled times.
- [ ] Tap the 45-minute reminder: Dodger opens on the pre-baked route.
- [ ] Reminders → Calendar backup → Add to calendar. On iPhone this opens the served .ics. **Unverified:** whether iOS shows "Add All" from an installed web app. If it opens a blank sheet or does nothing, note it. The fallback is to open https://dodger.nyc/app/ in Safari and add it from there.

## 2. Android in Chrome

- [ ] Open https://dodger.nyc/app/ in Chrome. No install gate; onboarding starts directly.
- [ ] After "How far will you walk?" → Done, "Put Dodger on your Home Screen" appears with Install Dodger (only if Chrome offers install; it may wait until you've visited twice).
- [ ] Install. Chrome's own dialog appears, not the mini-infobar.
- [ ] Save a spot → Turn on reminders → Allow → the test push arrives.
- [ ] Reminders show "I moved it" and "Snooze 10 min" buttons. Snooze brings the same reminder back in about 10 minutes. I moved it opens Dodger on "Did you get a ticket?".
- [ ] If you skipped install, the parked card shows Install Dodger.
- [ ] Reminders → Add to calendar (Android, desktop) offers Google Calendar or Other calendar app. Google Calendar opens a filled-in event; Other calendar app downloads an .ics that imports.

## 3. Permission denied → calendar

- [ ] On a fresh install, save a spot and tap Turn on reminders → Don't Allow. The toast says "Reminders off"; tapping it opens Reminders with "Notifications are off for Dodger", the platform's steps to turn them back on, and calendar buttons.
- [ ] Save another spot: no ask this time, just the toast.
- [ ] Parked card badge says "No reminders. Set up" (yellow) until you add to calendar, then "Calendar reminders".
- [ ] "Use my calendar instead" on the first ask adds the calendar without the system prompt, and later parks don't ask again.

## 4. In-app browser

- [ ] Send yourself https://dodger.nyc/app/ in an Instagram DM (or Gmail) and open it there.
- [ ] The first screen is "Open Dodger in Safari" (Chrome on Android) with Copy the link.
- [ ] Copy the link, paste it in Safari, and you're on the iPhone install screen.

## 5. Re-parking reschedules

- [ ] With reminders on and a spot saved, save a different spot (I moved the car → No ticket, then save again).
- [ ] QStash Messages: the old spot's messages are gone (cancelled), and new ones match the new move-by time.
- [ ] If an old one slips through anyway, it is dropped (logs show `stale`), so no wrong reminder arrives.
- [ ] Parked card, Tomorrow's sweep might be called off → It's suspended. Update my spot moves the deadline, and the reminders follow.

## 6. I moved the car cancels

- [ ] I moved the car → No ticket.
- [ ] Upstash: `dev:<id>` has no `spot` any more; QStash: its messages are cancelled.
- [ ] No reminder arrives at the old times.

## Known limitations for the beta

- Clearing Safari or site data (or deleting the Home Screen app) makes a new device id: reminders must be turned on again.
- iPhone notifications have no action buttons; a tap opens the right screen.
- Reminders more than 6.5 days out wait for the daily cron (09:00 UTC, within the hour on Vercel Hobby) to be handed to QStash.
- Funnel events go to Mixpanel only once `VITE_MIXPANEL_TOKEN` is set at build time.
