# Dodger in a native iOS shell (Capacitor spike)

Spike, Dec 24, 2026. Matt approved it in his review inbox the same day. Nothing was submitted, no Apple account was created and no signing settings were added.

## Summary

The web app runs unchanged inside a Capacitor 9 iOS shell. One build flag (`DODGER_NATIVE=1`) serves it from the app's own files at the root, drops the service worker and sends `/api` calls to dodger.nyc. All street tiles ship inside the app, so the whole city works offline from the first launch, which the web app can't do. What a release still needs, in order of size:

1. Native push (APNs) in place of Web Push: a Capacitor plugin on the phone and a second send path in `api/_lib/push.js`. About 3 to 5 days.
2. Server changes so sign-in and sync work from the app: `capacitor://localhost` in `AUTH_TRUSTED_ORIGINS` and CORS on `/api`, or keep the native HTTP bridge used here. Half a day.
3. Native location (`@capacitor/geolocation`), so the app gets one iOS prompt with Dodger's wording and can later run background parking detection. 1 to 2 days, more for background.
4. Universal links (`apple-app-site-association` on dodger.nyc), so reminder and calendar links open the app instead of Safari. Half a day.
5. Store listing, privacy labels, screenshots and TestFlight. Matt creates the Apple Developer account ($99 a year).

App Store review risk under guideline 4.2 (minimum functionality) is real for a wrapped web app. Native push, offline street data, location and a widget or Live Activity for the move time are what make the case. Ship 1 and 3 before the first submission.

## What's in the PR

- `capacitor.config.ts`: app id `nyc.dodger.app`, name Dodger, web files from `dist-native/`, `CapacitorHttp` on.
- `ios/`: the Xcode project Capacitor generates (Swift Package Manager, no CocoaPods), with Dodger's icon, a dark launch screen, portrait only, and the location usage string. The built web files (`ios/App/App/public`) are gitignored and copied in by `npm run build:ios`.
- `vite.config.ts`: with `DODGER_NATIVE=1`, base `/`, output `dist-native/`, no PWA plugin, `__SIM__` off, `__NATIVE__` on. Without it, nothing changes: `npm run build`, the Vercel deploy, `npm test`, `npm run lint` and `npm run e2e` all pass as before.
- `src/native.ts`: `installNativeFetch()` (relative `/api/` calls go to `https://dodger.nyc`, or `VITE_NATIVE_ORIGIN` at build time), `webOrigin()` and `webAppUrl()` for links that leave the phone (calendar files, morning-route links, the Victory Lap share text).
- `src/ui/platform.ts`: in the app, `isStandalone()` is true (so the install guide never shows) and `pushSupported()` is false (WKWebView has no Web Push; the reminders ask offers the calendar instead).

To run it: `npm run build:ios`, then open `ios/App/App.xcodeproj` in Xcode and run the App scheme on a simulator. A device build needs Matt's team in Signing & Capabilities; leave that setting out of commits.

## Simulator walk

Not run yet. The app builds for the simulator with Xcode 27.1 (App scheme, Debug, iOS 27.1; this Mac's only simulator runtime takes the iPhone Duo device type). Launching it needs Matt to allow the iPhone Duo simulator in the Claude app's iOS Simulator panel, which he couldn't do while away from the computer. Once allowed, the walk covers Welcome, Where's your car?, Find a spot and a drive, with screenshots in `docs/native-ios/`, and settles the open rows below (WebGL, location prompts, live `/api` calls).

## What breaks inside the shell

| Area | In the shell | Fix for a release |
|---|---|---|
| `/api` calls | The page's origin is `capacitor://localhost`, so relative `/api/...` hits the app's own files. `installNativeFetch()` sends them to dodger.nyc. The API sends no CORS headers (checked: `GET /api/auth/get-session` from `Origin: capacitor://localhost` returns no `Access-Control-Allow-Origin`), so the spike turns on `CapacitorHttp`, which carries `fetch` through iOS networking and skips CORS. | Keep the native bridge or add CORS for `capacitor://localhost` on `/api` (an `OPTIONS` answer plus headers in `api/_lib/push.js` `json()` and the auth handler). The bridge doesn't support `keepalive` (sync's flush on hide) or streaming bodies, so CORS is the cleaner long-term path. |
| Sign-in (Better Auth) | Better Auth only checks the origin when the request carries a cookie. The app sends its session as a bearer header, so the code and sign-in calls pass today. iOS networking keeps cookies Better Auth sets, though, and a later POST with that cookie and no `Origin` would be refused (`MISSING_OR_NULL_ORIGIN`). | Add `capacitor://localhost` to `AUTH_TRUSTED_ORIGINS` in Vercel, and keep cookies out of the app's requests. Test sign-in on TestFlight with a real email; the spike didn't send codes, to stay inside Resend's 90-a-day cap. |
| Service worker and offline tiles | WKWebView runs no service worker for an app's own scheme, so the native build has none. Offline works anyway: every tile ships in the app (213 MB of JSON in `dist-native/data`; it compresses well in the .ipa, estimate 40 to 60 MB). Map style, fonts and OpenFreeMap tiles use the browser cache only, so the base map can be blank offline. | Fine as is for streets. For the base map, either accept it or bundle a small vector tile set (PMTiles) for the five boroughs. App updates come through the App Store instead of `autoUpdate`; for data refreshes between releases, fetch new tiles from dodger.nyc/app/data (static files there already answer `Access-Control-Allow-Origin: *`). |
| Data freshness | Bundled tiles are as old as the build. A tile renumbering (`coverage.moved`) only reaches the app with a new release. | Ship a release after each `build-data` run, or load `coverage.json` from the site and fall back to the bundled copy. |
| MapLibre and three.js (WebGL) | WebKit's WebGL, same engine as Safari. See the walk above. | None expected. |
| localStorage and IndexedDB | Both work and persist in the app's own container. iOS can clear WKWebView storage under low disk space, as it does for Safari, so the server copy from accounts matters more. A spot saved in Safari or the Home Screen app does not carry over (separate storage); signing in with the same email brings it. | Consider `@capacitor/preferences` for the session token so it survives storage eviction. |
| Geolocation | `navigator.geolocation` works with `NSLocationWhenInUseUsageDescription` in Info.plist. See the walk for how many prompts appear. `LocationAsk` still shows first, as on the web. | Use `@capacitor/geolocation` so there is one iOS prompt with Dodger's wording and so background location is possible later. |
| Install guide (`InstallGate`) | Never shows: `isStandalone()` is true in the native build. `CarryOver` (spot left in Safari) also never shows. | None. |
| Reminder links and calendar files | Calendar `.ics` links and the morning-route links now point at dodger.nyc/app/, which opens Safari, where the spot isn't saved. | Universal links: serve `/.well-known/apple-app-site-association` for `/app/*` and add the Associated Domains capability (needs the Apple team ID). |
| Push | `pushSupported()` is false, so the reminders ask offers the calendar. | Native push, below. |
| Analytics | Mixpanel runs as on the web; `standalone` reads true. | Add a `platform: ios-app` super property so the funnel can tell the app from the Home Screen web app. |
| Note tool, simulator, dev flags | `__SIM__` is off in the native build; dev-only `?` flags are off as in production. | None. |

## What a release needs

### Native push in place of Web Push

On the phone: `@capacitor/push-notifications` asks for permission, registers with APNs and returns a device token. `src/ui/push.ts` gets a native branch: `subscribe()` sends `{ deviceId, apns: token, platform: 'ios-app' }` instead of a Web Push subscription, and the reminders ask treats push as supported in the app. Notification taps arrive as a plugin event instead of `notificationclick` in `public/push-sw.js`, so the route-opening and snooze logic moves into the app (or a notification content extension for the Snooze action, which iOS supports natively, unlike iOS Web Push).

On the server, `api/_lib/push.js`:

- Device records keep either `sub` (Web Push) or `apns` (token). `validSub` gets a sibling that accepts a 64-hex APNs token.
- `push()` branches: Web Push stays on `web-push`; APNs goes to `https://api.push.apple.com/3/device/<token>` over HTTP/2 with a JWT signed by an APNs auth key (`.p8`). Node's `http2` module does this without a new dependency; `@parse/node-apn` is an option. New env vars: `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY` (the .p8 contents, in Vercel only, never in the repo), `APNS_TOPIC` (`nyc.dodger.app`), and `APNS_SANDBOX` for TestFlight debug builds.
- APNs answers 410 `Unregistered` or 400 `BadDeviceToken` for a dead token; treat those like Web Push's 404 and 410 and delete the device.
- The payload maps to `aps.alert` (title, body), `thread-id` (the current `tag`), `category` for the Snooze and Moved actions, and Dodger's own fields beside `aps`. QStash scheduling, the 6.5-day queue, `clearUserSpots`, the ASP suspension pushes and account linking don't change: they work on device ids.
- Tests: `tests/pushServer.test.ts` mocks `web-push`; add a mocked APNs sender.

Estimate: 3 to 5 days including TestFlight testing on a real phone (the simulator can receive simulated pushes with `xcrun simctl push`, but not APNs).

### Background location for parking detection

Today parking detection (`useParkGuess`, `carMoved`) only runs while the app is open. A native app could notice the car stopping with the app closed:

- Cheapest and safest for review: Core Motion's automotive activity plus a single location fix when driving ends ("significant location change" or region monitoring around the car). No continuous GPS, small battery cost. Needs a small Swift plugin or a community plugin (`@capacitor-community/background-geolocation` keeps GPS running, which is heavier).
- Needs "Always" location permission and `UIBackgroundModes: location`. Apple asks for a clear reason in the usage string and in review notes, and users often decline Always. Ask for it only after the first saved spot, with When In Use as the default.
- Not needed for the first release. Ship When In Use first; add background detection as a second release once the app is in the store.

### App Store review: guideline 4.2

4.2 (minimum functionality) rejects apps that are "a repackaged website" without app-like features. Dodger has a fair case, and these strengthen it:

- Native push reminders before the sweep, with Snooze and Moved actions on the notification. This is the strongest single feature and the reason the app exists.
- Works offline across all five boroughs from the first launch (bundled tiles).
- Location use for saving the car and following a drive.
- A Home Screen or Lock Screen widget, or a Live Activity counting down to the move time. Small to build with WidgetKit (a Swift target reading the move time the app writes to an App Group), and it reads as native in review.
- Review notes that explain the flow, with a demo spot so the reviewer doesn't need to be in NYC: say that Find a spot needs a car saved in New York, and offer the steps.

Other guidelines that apply:

- 5.1.1(v): account deletion in the app. Already there (You → Account → Delete account).
- 4.8 (Sign in with Apple) applies only to third-party social sign-in. Email codes don't trigger it.
- The account wall after the free day is allowed, as long as the account is free. Selling Dodger Plus in the app later must use In-App Purchase (3.1.1); RevenueCat's Capacitor plugin covers it (see the RevenueCat spike note).
- 2.5.4: background location only for the feature it's declared for.
- The camera heads-up copy already says "suspected" and is about safety, which matches Apple's line on speed camera features.

### Privacy labels

What the app collects today, as App Store Connect would ask it (to confirm against `docs/tracking-plan.md` before submitting):

| Data | Collected | Linked to the user | Purpose |
|---|---|---|---|
| Email address | Yes, for accounts | Yes | App functionality |
| Precise location | Not sent as coordinates; the saved block (id and label) goes to the server for reminders and sync, which is block-level location | Yes when signed in | App functionality |
| Photos | Sign photos sent with This looks wrong | Not linked unless signed in | App functionality |
| User content | Feedback and reports | Yes when signed in | App functionality, customer support |
| Identifiers | Device id (push), Mixpanel distinct id, user id | Yes | App functionality, analytics |
| Usage data and session replay | Mixpanel events and session replay | Yes after sign-in (`identify`) | Analytics |
| Diagnostics | Errors in Mixpanel | Yes | Analytics |

Tracking (ATT): not today, since no data goes to data brokers or ad networks. If Dodger later sells or shares location data with other companies, that is "tracking" under Apple's rules: the label must say so and the app must show the App Tracking Transparency prompt first. Mixpanel session replay should mask the map and email fields before submission.

The app also needs a privacy policy URL (dodger.nyc/privacy/ exists) and a support URL (dodger.nyc/help/).

### Accounts and costs

- Apple Developer Program: $99 a year, created by Matt (as an individual, or as an organization with a D-U-N-S number if Dodger is an LLC; the organization route shows the company name on the store and takes longer to approve).
- Signing: automatic signing in Xcode with Matt's team. No certificates or keys go in the repo. CI builds (Xcode Cloud, 25 free hours a month with the membership, or GitHub Actions) keep signing secrets in their own settings.
- APNs auth key: created in the developer account, stored only in Vercel env vars.

### Release checklist

1. Matt creates the Apple Developer account and the app record (`nyc.dodger.app`).
2. Native push (client and server) and the `platform: ios-app` property.
3. `AUTH_TRUSTED_ORIGINS` plus CORS on `/api`, or confirm the native bridge covers sync's hide flush.
4. `@capacitor/geolocation`; universal links.
5. Optional for the first submission, helps 4.2: a move-time widget.
6. Store listing: screenshots at 6.9" and 6.5", description through the `copywriting` skill, privacy labels, review notes with a demo path.
7. TestFlight with the beta testers, then submit.
