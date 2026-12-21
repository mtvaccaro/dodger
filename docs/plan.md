# Dodger: plan for milestone 1

## Context

Dodger is a single-user, mobile-first web app for street parking in Park Slope, Brooklyn. Finding a spot means driving a route that passes as much legal curb as possible with the longest ticket-free runway, weighed against the walk home. State lives on the device. Signing in (an emailed code; free, and needed after a free day to find, drive and save spots) keeps a server copy of settings, the car and move history and syncs it across phones; reminders run on a small server (Vercel functions with Redis and QStash).

The repo at `~/dodger` is empty apart from a README and `.gitignore` (commit `a44c857`).

Milestone 1 covers sections 1–4 of the brief plus streaks and stats from section 5:

- In: onboarding and walk zones, the runway engine, the sweep router, Parked Here with reminders, the snow-day status link, streaks and stats.
- Out: sign-pole photo OCR (deferred; the photo is stored but not read), the Driver HUD, Ban Block.

## Stack

- Vite + React + TypeScript, installable PWA via `vite-plugin-pwa` (offline app shell and data).
- MapLibre GL JS with a free vector tile source (OpenFreeMap), so there is no map API key.
- Zustand for app state. localStorage for preferences; IndexedDB (`idb-keyval`) for routes, parking history and photos, which are too large for localStorage.
- Web Worker for routing so the UI never blocks.
- Vitest for the engine. Playwright for a mobile-viewport smoke test.
- Deploy to Vercel as a static site.

Path to iOS: `src/engine/` stays pure TypeScript with no DOM or React imports. When a native app is wanted, wrap the PWA with Capacitor first; that unlocks local notifications and background location, which matter here (see Reminders). A full React Native/Expo rewrite can reuse `src/engine/` and the data files unchanged.

## Repo layout

```
scripts/build-data/     Node pipeline: download, project, snap, compile
data/raw/               downloaded source files (gitignored)
public/data/            compiled Park Slope dataset (committed)
src/engine/             pure TS: rules, calendar, runway, zones, router, stats
src/worker/             Web Worker wrapping the router
src/ui/                 React screens and components
src/store/              Zustand stores and persistence
tests/                  Vitest fixtures; Playwright smoke test
```

## Phase 0: scaffold

Vite React TS app, PWA plugin, MapLibre map centered on Park Slope, ESLint and Prettier, Vitest, a CLAUDE.md describing the layout and commands.

## Phase 1: data pipeline (`scripts/build-data/`)

Runs offline on a dev machine; output is committed so the app loads a static dataset.

1. Park Slope polygon (roughly Flatbush Ave / Prospect Park West / 15th St / 4th Ave; confirm the exact edges with the user).
2. OSM via Overpass: drivable ways with `oneway` tags, plus footways for walking. Build a directed drive graph and an undirected walk graph.
3. NYC Open Data "Parking Regulation Locations and Signs" (Socrata, filter to Brooklyn and the polygon). Convert sign X/Y from EPSG:2263 to EPSG:4326 with `proj4`.
4. Split drive ways at intersections into block-faces: one per street segment per curb side, keyed by `segmentId:side`.
5. Snap each sign to its block-face using nearest segment plus the dataset's side-of-street field.
6. Parse sign text into rule objects `{kind, days, start, end, exceptions}` (kinds: ASP street cleaning, no parking, no standing, no stopping, bus stop, commercial, school days, metered). Keep unparsed text and log it; parser accuracy is the main risk in the project, so it gets a fixture suite of real sign strings.
7. Mark block-faces disqualified when any sign is an all-times NO STANDING / NO STOPPING / BUS STOP / active COMMERCIAL.
8. Usable curb length = segment length minus 15 ft per hydrant on that side (NYC hydrant dataset) minus Citi Bike dock footprints (GBFS station_information).
9. MapPLUTO `UnitsRes` per adjacent tax lot → a density score per block-face (lower is better; Prospect Park West gets a fixed bonus).
10. Emit `public/data/parkslope.json` (graph, block-faces, rules, curb length, density). Target under ~2 MB gzipped.

Dataset IDs and field names are confirmed against the live Socrata metadata during this phase.

## Phase 2: runway engine (`src/engine/`)

- `calendar.ts`: ASP suspension dates for 2026–27 (including Dec 25 2026 and Jan 1 2027) in an editable JSON file the user can amend in Settings; NYC public school holiday list with a toggle; Sundays non-ASP.
- `runway.ts`: `nextTicketable(blockFace, from: Date, prefs) → Date | null`. Walks forward day by day through the rules, skipping suspended days and school-day rules on school holidays. All times in `America/New_York`.
- Unit tests cover suspension bridging (a Thursday holiday turning a Thursday block into a following-week block), school-day toggling, overnight rules, and DST edges.

## Phase 3: onboarding and walk zones

- Onboarding screens: drop the Home Pin on the map, set the three zone thresholds (defaults ≤5, 5–9, 9–14 min), car length (compact/sedan/SUV, which sets a minimum usable curb length), right-side parallel preference toggle.
- `zones.ts`: Dijkstra over the walk graph from the home node at ~1.3 m/s gives walking minutes to every node; each block-face takes the time at its midpoint. Recomputed only when home or thresholds change, then cached.
- Map layer colors block-faces by zone, with Red hidden unless "Expand to Desperation Zone" is on.

## Phase 4: sweep router (`src/engine/router.ts`, run in `src/worker/`)

- Inputs: start point, start time, target move time (default Max Runway), prefs.
- Bucket each viable block-face by its next ticketable day: Bucket 1 = Sunday, holiday-bridged, or meets the target move time; then Saturday, Friday, Thursday, and so on.
- Ordered passes: B1 Green → B1 Yellow → B2 Green → B2 Yellow → … with Red appended only when expanded.
- Curb credit per traversal: on one-way streets both curbs count; on two-way streets only the right curb in the direction of travel counts.
- Within each pass, solve a directed rural-postman approximation: greedily drive to the nearest uncovered required edge (Dijkstra on the one-way-legal drive graph), traverse it, repeat; then a cheap improvement pass that removes avoidable repeats. Score ties break on density score and curb length.
- "Just Swept" boost: if the start time is inside a 90-minute cleaning window and that block's window ends within 20 minutes, move it to the front of its zone and tag it "Just Swept — stay in car until HH:MM".
- Output: one polyline, the ordered block-face list with bucket and zone, and the total drive distance. Performance target: under 200 ms for all of Park Slope on a mid-range phone.

## Phase 5: Parked Here and reminders

- Big "Parked Here" button: snap the GPS fix to the nearest block-face, store car pin, block-face, deadline, and optional sign photo (stored, not OCR'd).
- Auto-park prompt: while the app is open, a `watchPosition` heuristic (speed near zero for ~60 s after driving) offers "Parked here?". This only works with the app in the foreground on the web.
- On save, the worker pre-bakes Route A (Max Runway) and Route B (≥24 h runway) from the car's coordinates for the morning of the next cleaning, stored in IndexedDB so the morning open is instant.
- Reminders at 8:00 PM the night before, 45 min prior (linking to the pre-baked route via a deep link like `/route/A`), and 10 min prior.
  - The reliable path on mobile web is an `.ics` export with three alarms, added to the phone's calendar.
  - In-app notifications fire only while the app is open; scheduled web notifications without a push server are not available on iOS. Capacitor local notifications fix this later.
- Status banner with links to @NYCASP and the NYC 311 ASP status page, shown the evening before and the morning of a move.

## Phase 6: streaks and stats

- Each move is logged with a "got a ticket?" yes/no.
- Zero-Ticket Streak (consecutive moves without a ticket), average walk time home, longest single runway, top 3 MVP blocks by times parked weighted by runway length.
- Stats screen; streak shown on the home screen.

## Verification

- `npm run build-data` completes and prints counts: signs ingested, signs snapped, block-faces, unparsed sign strings (target: under 5% unparsed).
- `npm test`: engine tests for the rule parser, calendar, runway, zones, and router on a small hand-built fixture graph with known answers.
- Spot-check 5–10 real blocks near home against the signs on the street or Street View.
- Playwright at a 375×812 viewport: onboarding → route generated → Parked Here → `.ics` downloads with three alarms → stats update.
- Run on a real phone over the local network (`vite --host`), install as a PWA, and confirm it opens offline with the dataset.

## Ideas for later

Not scheduled. Gamification belongs on a home or profile page, not on the functional screens (drive, parked card), which stay focused on getting parked and moving in time.

- Home or profile page where streaks and stats live.
- Favorite or most-parked block.
- Heatmap of where you park.
- Fastest find and time-to-park history (removed from the parked card).
- 3D driving mode (the default drive view, with Map as the alternative; the standalone prototype is `/app/drive3d.html`): chase camera through a modeled Park Slope (PLUTO lots, street tree census) with curb callouts and a home marker. The sky follows the sun's position and live weather from Open-Meteo, queried at a fixed Park Slope point; `?sky=dawn|day|dusk|night|HH:MM` and `?weather=clear|cloudy|fog|rain|snow` override them for demos. Holiday decorations (Christmas and Hanukkah, Halloween, the Fourth, Easter) follow the calendar or `?holiday=`; Hanukkah dates in `src/drive3d/holidays.ts` run through 2028. Street trees are off by default (`?trees`). Shops open and close with the hour (most by 9 pm, a few late), and the sun's disc sits at its real position. Buildings are trimmed so a lot on a curve or corner never reaches across another street. `?tune` opens a tuning panel for holiday density and dates, sky and weather, camera and street details; changes apply live, stay on the device, and "Copy changes" gives the JSON to fold into the defaults in `src/drive3d/tuning.ts`.
- 3D drive, next: the drive drawer is too tall and busy over the 3D view. It cuts into the street and doesn't feel focused enough for someone driving. Slim it to a minimal strip in 3D (the next move and the curb to check, with Parked here and the Map | 3D switch), with the full card a tap away.
