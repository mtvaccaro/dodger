# Traffic coverage test (DODGER-55)

This is a one-week test of whether live traffic tiles cover Brooklyn's side streets. It's described in `docs/traffic-data-costs.md`. Nothing here ships in the app. Downloads and results go to `data/raw/traffic-coverage/`, which is gitignored. Delete them when the test is done, because the vendors' terms limit how long tile data may be kept.

## Run it

Tokens are read from the environment and never written to disk. Create them in each vendor's dashboard with no scopes beyond public tile reads.

```bash
export MAPBOX_TOKEN=pk....
export TOMTOM_KEY=....
```

1. Check that the token works and see what the tiles contain. Run it at zoom 15 and 16 to see where residential streets (`class: street` on Mapbox, road types 6 and 7 on TomTom) first appear:

   ```bash
   node scripts/traffic-coverage/collect.ts inspect mapbox --zoom 15
   ```

2. Check the request count before starting. A week of zoom 15 every 15 minutes is about 188,000 tiles, inside both free tiers:

   ```bash
   node scripts/traffic-coverage/collect.ts plan mapbox
   ```

   If residential streets only appear at zoom 16, add `--sample-zoom 16 --sample-every 12`. That fetches Park Slope, Bay Ridge, Bed-Stuy and Marine Park at zoom 16 every 3 hours and still stays under 200,000.

3. Run both vendors for a week, each in its own terminal, on a machine that stays awake (`caffeinate -i` on a Mac):

   ```bash
   caffeinate -i node scripts/traffic-coverage/collect.ts run mapbox
   ```

   ```bash
   caffeinate -i node scripts/traffic-coverage/collect.ts run tomtom
   ```

   Or run Mapbox from GitHub Actions so no machine has to stay awake. `.github/workflows/traffic-coverage.yml` fetches one round every 15 minutes while the repository variable `TRAFFIC_COVERAGE_UNTIL` is a future time. It needs the secrets `MAPBOX_TOKEN` and `ROUNDS_KEY`. Rounds are encrypted with `ROUNDS_KEY` before upload, because the repository is public. Download and decrypt them before the report:

   ```bash
   scripts/traffic-coverage/fetch-rounds.sh
   ```

   GitHub runs scheduled workflows late or skips them when it's busy, so expect fewer than 672 rounds.

4. Report:

   ```bash
   node scripts/traffic-coverage/report.ts mapbox
   ```

   This writes `mapbox-report.md` (coverage by neighborhood), `mapbox-neighborhoods.csv` and `mapbox-watch.csv`. The watch file has Berkeley Place, Union Street and Plaza Street round by round. The first run downloads Brooklyn's streets from Overpass and the NTA boundaries from NYC Open Data, then caches them.

`dryrun` in place of a vendor uses OpenFreeMap's public road tiles, with road class standing in for congestion. It checks fetching, decoding and the report without a token. It always shows 100% coverage.

## What the report measures

Streets are the OSM classes the Park Slope dataset drives (primary through living_street) inside Brooklyn, sampled every 20 m. A sample counts as covered in a round when a traffic line passes within about 20 m of it. For each neighborhood, the report gives:

- the share of street length that ever had traffic data
- the share that had data in at least half the rounds
- the share that was ever heavy or severe

The go/no-go rule in `docs/traffic-data-costs.md`: at least one vendor covers 80% or more of drivable streets in every neighborhood Dodger plans to serve, and shows the backups Matt knows about.

TomTom's level mapping (`common.ts`) assumes the `relative0` style's `traffic_level` is current speed divided by free-flow speed. Confirm the property names with `inspect` before the week starts.
