# Dodger

Single-user, mobile-first PWA for sweeping Park Slope street parking. No backend; all user state stays on the device.

The milestone plan lives in `docs/plan.md`.

## Layout

- `scripts/build-data/` Node pipeline that downloads NYC Open Data + OSM and compiles `public/data/parkslope.json`. Run on a dev machine; commit the output.
- `data/raw/` downloaded source files (gitignored).
- `src/engine/` pure TypeScript: rules, calendar, runway, zones, router, stats. Must not import DOM, React, or browser APIs, so it can be reused by a Capacitor or React Native app.
- `src/worker/` Web Worker that runs the router off the main thread.
- `src/ui/` React screens and components. `src/store/` Zustand stores; preferences in localStorage, routes/history/photos in IndexedDB.
- `tests/` Vitest tests for the engine.

## Commands

- `npm run dev` dev server (exposed on the LAN for phone testing)
- `npm test` Vitest
- `npm run lint` oxlint
- `npm run build` typecheck and production build
- `npm run build-data` rebuild the Park Slope dataset

All times are computed in `America/New_York`.
