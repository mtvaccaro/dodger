# Paid traffic data: what covers side streets and what it costs (DODGER-55)

Recommendation: before paying for anything, run a free one-week coverage test of Mapbox's live traffic tiles, and TomTom's in parallel. Live congestion tiles are the one option that covers residential streets, is cheap enough at Dodger's scale, and fits the app with no backend. A Park Slope route plan needs about 6 to 20 tiles, so a plan costs a fraction of a cent, and the free tiers cover tens of thousands of plans a month. Two things are unknown. Do Berkeley Place, Union Street and Plaza Street actually get congestion data? And does Mapbox's in-vehicle licence clause apply to Dodger? Skip Google, whose terms rule it out. Skip the historical typical-speed products, which are sold only through annual enterprise contracts at unpublished prices for the kind of data that DODGER-52 found barely changes routes.

Researched 2026-12-20 from each vendor's own pricing, docs and terms pages, as noted. No vendor publishes prices for its historical speed products. Prices marked "aggregator" come from third-party listings and are unverified.

## Why live data, not typical speeds

DODGER-52 (`docs/traffic-spike.md`) found that avenue speeds barely change between rush hour and midday. The slowdowns Matt sees on Berkeley Place, Plaza Street and Union Street are backups that come and go. A typical-week average smooths those out, while live congestion catches them as they happen. A sweep takes about 15 minutes, so "congested now" is a good guide to the drive ahead. Live data also avoids the problem a weekly table has: it isn't a fixed table shipped in `parkslope.json`, which most licences forbid redistributing anyway.

## Options

| Option | What it is | Side streets? | Cost | Licence fit for Dodger |
| --- | --- | --- | --- | --- |
| Mapbox Traffic v1 vector tiles (live) | Congestion level (low / moderate / heavy / severe) and closures per road segment, updated about every 8 minutes | Yes. The `street` class covers OSM residential, unclassified and living_street roads. Coverage depends on probe data. | 200,000 tile requests a month free, then $0.25 per 1,000 (mapbox.com/pricing, 2026-12-14) | Attribution required. The ToS says apps "primarily intended for use within vehicles" need a separate commercial licence. Dodger is a driving app, so ask Mapbox before shipping. The Product Terms PDF couldn't be read, so its rules on SDKs, caching and derived data are unchecked. |
| TomTom Traffic Flow vector tiles (live) | Flow per segment, filterable by road type 0 to 8, including 6 "Local road" and 7 "Minor local road" | Road types exist for local roads. Whether NYC local roads have data is undocumented. | 200,000 tile requests a month free. The per-1,000 price isn't on docs.tomtom.com/pricing (aggregator: about $0.08). | The terms page returned no clause text, so caching, use with MapLibre and use as routing input are unverified. TomTom also says new integrations should use its Orbis v2 APIs. |
| TomTom Flow Segment Data (live) | Speed and free-flow speed for the segment nearest one point | FRC0 to FRC6 documented | 20,000 requests a month free | One point per request, so a whole neighborhood takes hundreds of calls. Poor fit. |
| HERE Traffic API v7 flow (live) | Speed, free-flow speed and jam factor. One `bbox` request returns the whole area (max 1° × 1°). | Classes 1 to 5 can be filtered. Whether NYC class 5 roads have data is undocumented. | here.com shows "Contact us" only (aggregator: 5,000 a month free, then about $2.92 per 1,000) | Results may be cached 30 days and combined "for the purpose of generating location responses, such as a route". But 3.c(x) bars using HERE materials to "create, develop, enhance, test, or evaluate" a product, so this needs legal review. |
| Google Routes API (traffic-aware) | Travel times for routes Google plans itself | Yes | 5,000 a month free, then $10 per 1,000 (Compute Routes Pro and Route Matrix Pro) | Ruled out. Terms 20.2 say "must not use Google Maps Content from the Routes API in conjunction with a non-Google map", and Dodger uses MapLibre. Only lat/lng may be cached, for 30 days, and durations can't be stored (3.2.3(b)). It also returns whole routes, not block costs Dodger's router can use. |
| Mapbox Traffic Data (typical and live files) | 2,016 five-minute speeds per segment for a typical week, keyed by OSM node pairs, updated monthly | Segments with too little data are left out. Side-street coverage is unstated. | Enterprise licence only, priced by quote | Mapbox markets it for "custom routing engines", and the node-pair key matches Dodger's OSM-built graph. An annual contract for data DODGER-52 says adds little. |
| HERE Traffic Patterns / Traffic Analytics | Average speed per road in 15-minute slots by weekday, from three years of history | HERE says "every road in the HERE map database" | By quote only, and the queryable range depends on the contract | Keyed to HERE's map, so it would need matching to OSM. Same problem as above. |
| TomTom Traffic Stats | Historical per-segment speeds (mean, median, percentiles, sample size) | Unverified for local roads | "Contact us". 30-day free trial for the API, 60 days for batch. | A one-off trial could answer a research question but can't power the app. |
| INRIX, StreetLight | Enterprise traffic analytics | n/a | By quote only | Built for agencies and planners. Not considered further. |

## Cost at Dodger's scale

The Park Slope dataset covers lng −73.996 to −73.962 and lat 40.658 to 40.690. At zoom 14 that's 6 tiles, at zoom 15 it's 20, and at zoom 16 it's 63. Docs don't say which zoom first includes the `street` class. These estimates assume zoom 15, so 20 tiles per route plan, and an average of 2 plans per active user per day, counting reroutes.

| Active users | Tiles a month | Mapbox cost a month |
| --- | --- | --- |
| 100 | 120,000 | $0 (inside the free 200,000) |
| 1,000 | 1.2 million | about $250 |
| 5,000 | 6 million | about $1,500 (assuming the $0.25 rate holds; the page lists tiers above 2 million that weren't checked) |

If the `street` class appears at zoom 14, divide these costs by about 3. Two other ways to cut them: share one fetch across users with a 5-minute edge cache, or fetch only when a plan starts during the day. TomTom's tiles would be about a third of Mapbox's price if the aggregator figure is right. Neither option needs a backend for routing. Both vendors issue client keys that can be restricted to Dodger's domain, the tiles are fetched in the worker, and matching to Dodger segments happens on the device.

Engineering cost isn't covered here. If the test passes, building it means: fetch tiles, match congestion segments to Dodger segments by geometry, turn congestion levels into cost factors, fall back to meters when offline, and add the explain and override requirements in `docs/traffic-spike.md`.

## Scaling to all of Brooklyn

Live tiles scale with users, not with area. A route plan only needs the tiles around the drive, about 1.5 km across, so it costs the same 6 to 20 tiles in Bay Ridge as in Park Slope. The per-user costs above hold for all of Brooklyn, or any city the vendor covers.

Above a certain number of users, fetching centrally is cheaper. One server would fetch every Brooklyn tile on a schedule and serve all users from that copy. Brooklyn's bounding box at zoom 15 holds about 440 tiles, roughly 240 of them on land.

| Central refresh at zoom 15 | Tiles a month | Mapbox cost a month |
| --- | --- | --- |
| Every 15 minutes | about 700,000 | about $125 |
| Every 5 minutes | about 2.1 million | about $475 |
| Every 5 minutes at zoom 16 (if residential streets need it) | about 7.8 million | about $1,900 |

That cost stays fixed however many people use the app. At 20 tiles a plan and 2 plans a day, the break-even with per-plan fetching is around 600 users (15-minute refresh) to 1,750 users (5-minute refresh). Central fetching needs a small server or edge function. It also raises a licence question for each vendor: may tiles be fetched once and served to many users, and may congestion be stored over time? Storing congestion over time would build Dodger its own typical-speed history for Brooklyn.

The historical products scale the other way: Mapbox licenses Traffic Data by region ("city, state, or country"), so the price follows geography and stays a quote. Dodger's own drive traces scale with users but start thin in each new neighborhood.

Coverage is the real scaling risk. How much probe data a side street gets varies across Brooklyn. Busy neighborhoods may be well covered while quieter ones, like Marine Park or Gerritsen Beach, have gaps. The coverage test should sample the whole borough, not just Park Slope.

## Recommended next step: one-week coverage test ($0)

1. Matt creates free Mapbox and TomTom developer accounts and gives the agent a URL-restricted public token. An agent can't create accounts.
2. A scratchpad script fetches all of Brooklyn's land tiles at zoom 15 every 15 minutes for a week, covering school mornings, dismissal, evening rush and a weekend. That's about 240 × 672, roughly 160,000 tiles, inside both free tiers. It also fetches zoom 16 for Park Slope and a few other sample neighborhoods, in case residential streets only appear there. Nothing ships in the app.
3. Measure, by neighborhood, the share of OSM drivable streets that ever carry congestion data and the share that ever show heavy or severe. In Park Slope, look specifically at Berkeley Place, Union Street and Plaza Street at the times Matt sees backups. Compare Mapbox against TomTom.
4. In parallel, ask Mapbox sales whether Dodger falls under the in-vehicle clause and what that licence costs. If the answer is expensive, TomTom or HERE becomes the default.

Go if at least one vendor covers most drivable streets (say 80% or more) in every neighborhood Dodger plans to serve, and shows the backups Matt knows about. That meets his rule that coverage must reach every block the router drives. No-go otherwise, and traffic awareness stays off.
