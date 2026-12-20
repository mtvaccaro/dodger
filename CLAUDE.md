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
- `e2e/` Playwright smoke tests.
- `site/` the landing page, served at `/`. `npm run build` copies it into `dist/`; the app itself builds to `dist/app/` and is served at `/app/`. `site/sw.js` retires the service worker from when the app lived at `/`.

## Commands

- `npm run dev` dev server at `/app/` (exposed on the LAN for phone testing)
- `/app/gps.html` on the dev server: fake GPS. Click or drag a pin, or drive the app's current route; the app (any tab, or a phone on the LAN) follows it until "Use real GPS". Relay in `scripts/dev/mockGps.ts`, app side in `src/dev/mockGps.ts`; neither ships in a build.
- `npm test` Vitest (engine and pipeline)
- `npm run e2e` Playwright smoke tests against a production build at iPhone size, including an offline reload
- `npm run lint` oxlint
- `npm run build` typecheck and production build
- `npm run build-data` rebuild the Park Slope dataset

All times are computed in `America/New_York`.

## Gotchas

- DOT sign coordinates sit on the street centerline, so the curb comes from the sign's `side_of_street`, not geometry.
- MapLibre finds its worker through a computed URL Vite can't see; `src/ui/MapView.tsx` bundles it with `?worker&url` and calls `setWorkerUrl`. Without that, the production map is blank.
- `src/engine/calendarData.ts` covers ASP suspensions through 2027 and the 2026–27 school year. Add the next year's dates from the DOT and DOE PDFs when they're published.
- Address search (`src/ui/geocode.ts`) calls NYC GeoSearch for addresses and Photon for places, straight from the browser with no key. Neither knows cross streets, so "7th Ave & Union" is matched on the device from the dataset's street names (`src/engine/places.ts`), which also works offline.

## Project tracking

Dodger's backlog lives in Notion (Dodger → Backlog). Follow the Agent Protocol page in that workspace:
- At start: pick the top Next/In progress task, set it In progress.
- Reference the task ID (DODGER-n) in commits and PRs.
- At end: set Ready to test (never Done), add the PR link, and overwrite Agent notes with: changed / left / how to test.
- New work found → new task in Inbox with Source = Agent found.
