# Citywide spike (throwaway, not for merge)

Spike for the citywide expansion task in the Notion Backlog. Findings are on the Notion page linked from that task.

- `DODGER_AREA=brooklyn OSM_TILES=4 node scripts/build-data/index.ts` builds a whole borough into `data/out-<area>/`
  (boundary: largest land ring from DCP Borough Boundaries, simplified by `simplify.py` into `scripts/build-data/areas/`).
  Overpass tiles are cached per tile in `data/raw-<area>/`, so a failed run resumes.
- `borough-signs.ts`: runs the app's sign parser over every distinct sign text per borough.
- `stays.ts <dataset> <nta.geojson> <Borough>`: per community district, viable share, sweeps a week, typical stay and best
  stay within a 5-minute walk (CAP_DAYS=8 reproduces the landing page's 6.1-day figure for the current area).
- `bench.ts`, `crop.ts`, `same.ts`, `tiles.ts`: router timing, disc crops, crop-vs-full route comparison, tile sizes.
- `coldstart.mjs`: cold and warm start of the production build for a returning user, throttled (run `npm run build` first).
- `maplines.mjs <cpuRate> label=file.json ... scene:label=file.json`: data parse, MapLibre block lines and 3D scene parse in
  throttled Chromium (the CPU throttle covers the main thread only, not MapLibre's workers).
