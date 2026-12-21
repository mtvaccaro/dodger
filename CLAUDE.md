# Dodger

Single-user, mobile-first PWA for sweeping Park Slope street parking. No backend; all user state stays on the device.

The milestone plan lives in `docs/plan.md`.

## Layout

- `scripts/build-data/` Node pipeline that downloads NYC Open Data + OSM and compiles `public/data/parkslope.json`. Run on a dev machine; commit the output.
- `data/raw/` downloaded source files (gitignored).
- `src/engine/` pure TypeScript: rules, calendar, runway, zones, router, stats. Must not import DOM, React, or browser APIs, so it can be reused by a Capacitor or React Native app.
- `src/worker/` Web Worker that runs the router off the main thread.
- `src/ui/` React screens and components. `src/store/` Zustand stores; preferences in localStorage, routes/history/photos in IndexedDB.
- `tests/` Vitest tests for the engine; `tests/fixture.ts` is a 3x3 street grid for router and zone tests.
- `e2e/` Playwright tests: `smoke.spec.ts` (the whole flow) and `devices.spec.ts` (the device checks a browser can cover, as WebKit iPhone Safari and Chromium Android Chrome). What still needs a real phone is `docs/beta-test-checklist.md`.
- `api/` Vercel functions for push reminders (plain JS with JSDoc, not TypeScript: Vercel's Node builder can't compile with TypeScript 7). `api/_lib/push.js` holds the device records (Upstash Redis), scheduling (QStash delayed messages; past 6.5 days they wait for the daily `api/cron/promote.js`) and sending (web-push, VAPID). Also `api/ics.js` (served .ics for iPhone), `api/waitlist.js` and `api/report.js` (This looks wrong: a Notion row in Site questions, plus the Redis list `reports`), and `api/feedback.js` (Send feedback on the You tab: a row in the Notion Feedback database, plus the Redis list `feedback`). Tests in `tests/pushServer.test.ts` mock all three services.
- `api/me/` account endpoints (Accounts, DODGER-75): `GET`/`DELETE /api/me`, `PUT /api/me/prefs`, `PUT /api/me/car`, `POST /api/me/car/leave`. Sign-in is Better Auth with an emailed 6-digit code, self-hosted in `api/_lib/auth.js` on the same Postgres; its endpoints are the four files in `api/auth/` (Vercel has no catch-all routes outside Next.js, so add a file to expose another). The app sends the session token as a bearer header. `api/_lib/db.js` is Postgres (Neon) and `api/_lib/account.js` the queries. Tables are in `db/migrations/`; `npm run db:migrate` applies new ones. Tests in `tests/accounts.test.ts` run the migrations, the SQL and the real sign-in on PGlite, with Resend and Upstash faked.
- `public/push-sw.js` push and notification-click handlers, pulled into the generated service worker by Workbox `importScripts`.
- `site/` the landing page, served at `/`. `npm run build` copies it into `dist/`; the app itself builds to `dist/app/` and is served at `/app/`. `site/sw.js` retires the service worker from when the app lived at `/`.

## Commands

- `npm run dev` dev server at `/app/` (exposed on the LAN for phone testing)
- `/app/gps.html` on the dev server: fake GPS. Click or drag a pin, or drive the app's current route; the app (any tab, or a phone on the LAN) follows it until "Use real GPS". Relay in `scripts/dev/mockGps.ts`, app side in `src/dev/mockGps.ts`; neither ships in a build.
- `/app/?plan=<lat>,<lng>` on the dev server: makes that point home, skips onboarding and opens the route view from there, with no location ask (`src/ui/App.tsx`, `src/ui/Home.tsx`).
- `npm test` Vitest (engine and pipeline)
- `npm run e2e` Playwright against a production build: the smoke run (Chromium, iPhone size) and the device checks (WebKit iPhone, Chromium Pixel; needs `npx playwright install webkit` once). `E2E_PORT=<port>` runs its preview server on another port.
- `npm run lint` oxlint
- `npm run build` typecheck and production build
- `npm run build-data` rebuild the Park Slope dataset
- `npm run indexnow` after a production deploy: tells IndexNow (Bing and others) every URL in the live sitemap (`scripts/site/indexnow.mjs`)

All times are computed in `America/New_York`.

## Gotchas

- Push env vars (Vercel): `NOTES_KEY` (the Note tool), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`, `PUBLIC_ORIGIN`, plus Upstash's `UPSTASH_REDIS_REST_URL`/`_TOKEN` (or `KV_REST_API_URL`/`_TOKEN`) and `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`. Missing ones make the endpoints answer 503 with a list. Accounts need `BETTER_AUTH_SECRET` (32+ random characters) and `DATABASE_URL` (or `POSTGRES_URL`, set by the Neon integration); sending codes also needs `RESEND_API_KEY`. Optional: `AUTH_EMAIL_FROM` (default `Dodger <hello@dodger.nyc>`) and `AUTH_TRUSTED_ORIGINS` (comma-separated extra origins allowed to call `/api/auth`, for dev). Without them `/api/me` and `/api/auth/*` answer 503 and nothing else changes. Resend's free plan sends 100 emails a day, shared with the question alerts, so codes stop at 90 a day (`CODE_LIMITS` in `api/_lib/auth.js`) and answer 429 `CODE_LIMIT`. `VITE_MIXPANEL_TOKEN` at build time turns on analytics and session replay: the app (`src/ui/analytics.ts`, Mixpanel SDK), the landing page and The Curb (`site/mp.js`; token stamped in by `scripts/site/stamp-token.mjs`) and push deliveries. Events and properties are listed in `docs/tracking-plan.md`; update it when you add one.
- The app only says reminders are on when they'll arrive: push confirmed by the server for this spot (`car.pushFor`) or a calendar export for the current move time (`src/ui/useAlertState.ts`).
- After Save spot: the reminders ask (`src/ui/ReminderAsk.tsx`) shows once per device, only when nothing was decided (`reminderStepFor` in `src/ui/reminderFlow.ts`; the answer is `dodger.reminderChoice`), then the Victory Lap for a spot from a drive, then a toast (`toast()` in `src/ui/toast.ts`). On the dev server, `?saved=drive|hand` saves a spot and runs that flow; `?push=on|off|denied|unsupported` fakes push (and the server, for `on`), `?choice=push|calendar|declined|off|none` what the device answered before, and `?panel=alerts` opens Reminders over Home, `?panel=settings` the You tab and `?panel=privacy` the privacy note in it.
- First run, car first (`src/ui/Onboarding.tsx`): Welcome, then the install guide on iPhone in the browser, then Where's your car?, the side picker and the reminders ask. Home and walk distance wait for the first Find a spot, or You → Home and walking distance (`src/ui/HomeSetup.tsx`; one walk answer, 5, 10 or 15 min, sets the rings at +4 and +9, `zonesForWalk` in `src/engine/zones.ts`). Which screen opens is `entryFor` in `src/ui/firstRun.ts`: anyone already onboarded goes straight to Home with their settings. On the dev server, `?first=welcome|install|car|pick` opens that onboarding screen and `?first=where|home` that HomeSetup screen, whatever the browser has saved.
- On iPhone a Home Screen web app has its own storage, apart from Safari, so the install screen comes right after Welcome, before any setup (`src/ui/InstallGate.tsx`). `?ua=ios`, `chrome-ios`, `firefox-ios`, `edge-ios`, `ios-old-chrome` or `instagram` previews those screens on the dev server (on a first run it opens on the install guide); the iPhone install steps match the browser (`IosInstallSteps`).
- Stats (`src/ui/StatsPage.tsx`, math in `src/engine/record.ts`): the stay the car is in now with a meter to its move time, this month against last month with a day strip, and records (longest stay, fewest moves in a complete month with a spot saved on 20 days or more, moved before the sweep N of M). A stay counts only up to its move time, or 45 days when it has none, and nothing resets to zero: no streaks. On the dev server, `?stats=none|one|month` replaces the saved spots with none, one spot parked 3 hours ago, or two months of moves, and opens Stats.
- A tab bar (`src/ui/TabBar.tsx`) switches three pages: Home, Stats (`src/ui/StatsPage.tsx`) and You (`src/ui/YouPage.tsx`: settings now, the account later; Reminders and Privacy open inside it). It sits in the app frame and shows only on those pages: never over a sheet (Reminders from the parked card, a tapped block), a drive or its route preview, Save spot, the reminders ask or the Victory Lap, and onboarding has none. Pages pad their bottom by `--tabbar-h` so nothing hides under it, and the wordmark sits on a solid strip over them. The open tab lives in `src/ui/tabs.ts`, so it survives Home making way for HomeSetup.
- Home is a page over the map (`src/ui/Home.tsx`; parked, `src/ui/ParkedCard.tsx`). Parked, the car's card holds Find a spot (yellow from 45 minutes before the move time), Moved the car and This looks wrong; from then on the card sits right under the time, ahead of the reminders, so Find a spot shows without scrolling. On the dev server, `?parked=calm|due|late` saves a spot near home with its move time a day out, 42 minutes out or 10 minutes past; add `&map` to open the spot on the full map.
- Matt's Note tool (`src/ui/NoteTool.tsx`, `src/ui/noteTool.ts`, `api/notes.js`): on his phone only, two buttons on the left edge (mic, pencil) open a slim bar that sends a line (dictated or typed), a picture of the screen and the screen's details to the Notion page Matt's UX notes. Unlocked by holding the word You at the top of the You tab and entering `NOTES_KEY`. With it on, the map and the 3D drive keep their pixels (`preserveDrawingBuffer`) so they show up in the picture. Process the notes with the `ux-notes` skill.
- The first route build explains itself (`explain` in `src/ui/RouteReveal.tsx`): it runs longer, each step says what it's reading, ruling out (red) and ranking (yellow), and the best blocks show how long they're good for. Later builds keep the short numbers. First means `isFirstRoute` in `src/ui/firstRoute.ts`: nothing in `dodger.routeIntro` and no spot saved from a drive. On the dev server, `?build=first|short` forces either.
- Parked without Save spot (`src/engine/parkGuess.ts`, `src/ui/useParkGuess.ts`): during a drive, stopping 90 s or walking away from where the car stopped opens Save spot as "Parked on X?", with the likely block picked (route blocks first) and the side left to the driver. An unfinished drive is kept in `dodger.openDrive` (localStorage, never sent), so the next open, or coming back after 10 minutes away mid-drive, asks "Did you park on X?". Save spot and End clear it. To test on the dev server, seed `dodger.openDrive` and reload, or drive a route with `/app/gps.html` and stop.
- No system permission prompt appears unasked: location goes through `locate()` in `src/ui/location.ts`, which shows `LocationAsk` first, and GPS watches only run once location is granted. `?ask=park|route|follow` (plus `&geo=denied`) opens that sheet on the dev server. `?geo=granted` treats location as allowed (the pane's browser denies it), so the `/app/gps.html` pin drives the app.

- Suspensions come only from Dodger's calendar (`src/engine/calendarData.ts`) and 311's live status; the app never asks the driver whether a sweep is off. Live status: `api/_lib/asp.js` reads portal.311.nyc.gov/home-cal (no key; undocumented, so parsing is strict) every 30 minutes from 5 AM to midnight through a QStash chain that the daily cron `/api/asp/poll` restarts, stores the next three days in Redis (`asp:status`), and pushes "No sweeping tomorrow" to parked devices whose sweep (`spot.sweep`) lands on a suspended day, cancelling their queued reminders; one found between 10 PM and 6:30 AM waits until 6:30 unless the sweep comes first. The app reads `GET /api/asp` at launch and on return to the front (`src/ui/liveAsp.ts`), keeps it in `calendarEdits.live` and works the move time out again. `?asp=today|tomorrow` fakes a snow day on the dev server. Days saved by the old "It’s suspended" button (`calendarEdits.addSuspensions`) are dropped when the parked card opens.
- Search basics run at the end of `npm run build` (`scripts/site/seo.mjs`): every `.html` in `dist/` outside `/app/` goes in `sitemap.xml`, and gets a canonical, og and twitter tags filled in from its `<title>` and meta description where it has none (the build fails on a page without both; `<meta name="robots" content="noindex">` keeps one out). A new page in `site/` still has to be added to the build's `cp` list. `site/robots.txt` allows every crawler, AI ones included.
- DOT sign coordinates sit on the street centerline, so the curb comes from the sign's `side_of_street`, not geometry.
- MapLibre finds its worker through a computed URL Vite can't see; `src/ui/MapView.tsx` bundles it with `?worker&url` and calls `setWorkerUrl`. Without that, the production map is blank.
- `src/engine/calendarData.ts` covers ASP suspensions through 2027 and the 2026–27 school year. Add the next year's dates from the DOT and DOE PDFs when they're published. Then run `node scripts/site/asp-calendar.mjs`, which copies the ASP days into `api/_lib/aspCalendar.js` for the status page (a test fails until you do).
- The public status page "Is alternate side parking in effect today?" is rendered on the server by `api/asp/page.js` (logic and copy in `api/_lib/aspPage.js`) and served at `/asp/` through a rewrite in `vercel.json`, so the answer is in the HTML with JavaScript off. It reads `asp:status` from Redis and falls back to the calendar, saying so. To move it, change `ASP_PATH`, the rewrites and the links in `site/index.html` and `site/curb/index.html`. The dev and preview servers serve it too (`scripts/dev/aspPage.ts`), with `?asp=today|tomorrow|clear` faking 311.
- Address search (`src/ui/geocode.ts`) calls NYC GeoSearch for addresses and Photon for places, straight from the browser with no key. Neither knows cross streets, so "7th Ave & Union" is matched on the device from the dataset's street names (`src/engine/places.ts`), which also works offline.

## Copy

Every user-facing string goes through a skill before it ships, whether you're writing it new or editing it:
- Product copy (anything in `src/ui/`, notifications, calendar text, error and empty states) uses the `ux-copy` skill.
- Landing page, meta tags, waitlist, social and pitch copy uses the `copywriting` skill, and headlines are scored with its `headline_scorer.py`.

Both skills read `.claude/product-marketing-context.md` first. That file holds Dodger's facts, allowed proof points, claims to avoid, voice and glossary, and it wins over either skill. The skills are vendored in `.claude/skills/`; to swap one for a better one, replace its folder and keep the pointer line (see each `SOURCE.md`). The last full audit is `docs/copy-audit.md`.

## Project tracking

Dodger's backlog lives in Notion (Dodger → Backlog). Follow the Agent Protocol page in that workspace:
- At start: pick the top Next/In progress task, set it In progress.
- Reference the task ID (DODGER-n) in commits and PRs.
- At end: set Ready to test (never Done), add the PR link, and overwrite Agent notes with: changed / left / how to test.
- New work found → new task in Inbox with Source = Agent found.

## Working alongside other sessions

Several Claude sessions work on Dodger at once. One coordinator session owns this folder; everything else works in its own worktree.

1. Only the coordinator works in `/Users/mattvaccaro/dodger` itself. Every other session works in its own worktree, `.claude/worktrees/dodger-<n>-<slug>`, on branch `claude/dodger-<n>-<slug>`, cut from the integration branch: `beta-reminders` until PR #1 merges, then `main`.
2. Stage and commit files by name. No `git add -A`, `git commit -a`, bare `git stash`, `git reset --hard` or `git checkout --` in a folder another session might use.
3. One Notion task per session. Before starting, check the In progress tasks for the same files (`src/ui/Home.tsx`, `src/index.css`, `site/index.html` and `src/engine/router.ts` change most often). If one overlaps, set Blocked by instead of working on the same files.
4. Before handing back, rebase onto the integration branch and pass `npm test`, `npm run lint`, `npm run build` and `npm run e2e`. Push the branch and open a PR against the integration branch. Only the coordinator merges.
5. After a merge, the coordinator removes the worktree and branch and archives the session.
6. Don't commit paths specific to one machine, such as worktree entries in `.claude/launch.json`.

Hooks in `.claude/settings.json` run `scripts/dev/session-guard.mjs`, so these rules hold even in a session that hasn't read this file. At start, a session is told where it is and which worktrees are in flight. In the main folder, any session but the coordinator gets file edits and git writes refused, with steps to make its own worktree. Every session, the coordinator included, gets `git add -A`, `commit -a`, `reset --hard`, bare `stash`, `checkout --` and `clean -f` refused there. The coordinator is the session id stored in `.git/claude-coordinator`. To hand the role to another session, run `node scripts/dev/session-guard.mjs claim <session id>`, and only when Matt asks.
