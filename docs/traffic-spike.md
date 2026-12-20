# Traffic spike: should the router cost blocks by time of day? (DODGER-52)

Recommendation: drop time-of-day costing, and don't build a school-dismissal or Barclays penalty yet. Free data covers only the bus avenues, their daytime speeds barely change from hour to hour, and re-costing those blocks by the hour leaves sweep routes almost unchanged at rush hour compared with midday. The one effect that showed up is that avenues are slower than side streets all day. If that's worth acting on, a single static cost factor on avenue blocks would capture it, but it should be calibrated from real car times first (see follow-up below).

Data checked 2026-12-20. All hours are America/New_York.

## Datasets

| Dataset | ID / URL | Current? | Park Slope coverage |
| --- | --- | --- | --- |
| MTA Bus Route Segment Speeds: Beginning 2025 | `kufs-yh3x`, https://data.ny.gov/d/kufs-yh3x | Yes. Jan 2025 to Nov 2026, updated 2026-12-12 | Bus avenues only: 5th Ave (B63), 7th Ave (B67/B69), Flatbush (B41, B67), 9th St and PPW (B61), Dean/Bergen (B65). Timepoint segments are 0.6 to 1.7 mi long, so no block-level detail. No side streets. |
| MTA Bus Route Segment Speeds: 2023 - 2024 | `58t6-89vi`, https://data.ny.gov/d/58t6-89vi | Frozen (last update 2025-01) | Same routes, older. Not used. |
| NYC DOT Traffic Speeds (real-time) | `i4gi-tjb9`, https://data.cityofnewyork.us/d/i4gi-tjb9 | Yes, live (latest 2026-12-11) | None. Brooklyn links are highways only (Gowanus, BQE, Verrazzano). |
| EZ Pass Readers 2026 (travel times) | `6a2s-2t65`, https://data.cityofnewyork.us/d/6a2s-2t65 | Yes, updated daily | None inside Park Slope. Nearest links: Flatbush north of Atlantic, Atlantic Ave west of Carlton. |
| DOT Automated Traffic Volume Counts | `7ym2-wayt`, https://data.cityofnewyork.us/d/7ym2-wayt | Updated 2026-03 | Volumes, not speeds, from short one- or two-week counts. Park Slope has three sites since 2019: 5th Ave Degraw to Berkeley (2024), 4th Ave 15th to 16th St (2021), Flatbush Atlantic to Eastern Pkwy (2024). |
| DOE school locations | `wg9x-4ke6` (2019-20), https://data.cityofnewyork.us/d/wg9x-4ke6 | Stale. The newest yearly release is 2019-20; `3bkj-34v2` (LCGMS) rows date from 2013 | 18 schools in Park Slope. Seven of them are at three 7th Ave addresses: PS 321 (180 7th Ave), the Magnet School of Math, Science and Design Technology (511 7th Ave), and five high schools on the John Jay campus (237 7th Ave). |
| DOE bell times | Middle School Directory `f6s7-vytj` (2021), High School Directory `23z9-6uk9` (2020) | Stale (2020-21 school year) | `start_time` / `end_time` for middle and high schools only, e.g. MS 51 8:40-3:00, JHS 88 8:20-2:35, Park Slope Collegiate 8:52-3:20. No free dataset has elementary bell times; most elementary schools dismiss around 2:20-2:50. |

None of these sources marks Barclays event nights. The MTA table is a monthly aggregate per day of week and hour, so a single event night can't be separated out.

## Bus speeds by hour

Trip-weighted average speed in mph, `sum(distance × trips) / sum(time × trips)`, over all months from Jan 2025 to Nov 2026. Bus speed includes stops at bus stops, so it's lower than car speed. What matters here is how much it changes from hour to hour.

Weekday:

| Corridor | 7am | 8am | 10am | noon | 2pm | 3pm | 5pm | 7pm | 9pm |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5th Ave (B63, 9 St to Atlantic) | 5.4 | 4.7 | 5.0 | 4.9 | 4.6 | 4.5 | 4.5 | 5.4 | 5.9 |
| 7th Ave (B67/B69, Union to 9 St) | 6.1 | 5.1 | 5.3 | 5.0 | 4.4 | 4.4 | 4.9 | 6.5 | 7.6 |
| 7th Ave south + PPW (9 St to 19 St, southbound) | 6.8 | 6.5 | 7.6 | 6.9 | 5.7 | 6.4 | 6.3 | 7.8 | 8.2 |
| Flatbush (B67 S, Flatbush/5 Av to 7 Av/Union) | 5.2 | 4.9 | 5.6 | 5.4 | 4.6 | 4.5 | 4.6 | 6.0 | 7.8 |
| Flatbush (B41 N, Empire Blvd to Atlantic) | 6.3 | 5.0 | 6.5 | 6.5 | 6.4 | 6.0 | 6.0 | 7.2 | 7.9 |
| 9th St (B61, 5 Av to Smith) | 6.6 | 5.6 | 6.3 | 6.3 | 6.3 | 5.7 | 6.4 | 7.8 | 9.1 |
| PPW + 9th St (B61) | 8.1 | 7.3 | 7.4 | 7.1 | 6.8 | 6.9 | 7.2 | 8.3 | 9.0 |
| Dean/Bergen (B65, 5 Av to Washington) | 6.8 | 5.4 | 5.6 | 5.2 | 4.6 | 4.7 | 5.0 | 5.9 | 6.5 |

Weekend:

| Corridor | 7am | 8am | 10am | noon | 2pm | 3pm | 5pm | 7pm | 9pm |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5th Ave | 7.3 | 6.2 | 5.4 | 5.1 | 4.9 | 5.0 | 5.1 | 5.1 | 5.8 |
| 7th Ave (Union to 9 St) | 8.2 | 7.7 | 6.5 | 5.9 | 5.9 | 5.8 | 6.1 | 6.8 | 7.9 |
| Flatbush (B41 N) | 9.4 | 8.4 | 7.5 | 6.9 | 6.5 | 6.6 | 6.9 | 7.5 | 8.2 |
| Dean/Bergen | 9.3 | 8.6 | 6.8 | 5.8 | 5.5 | 5.5 | 5.7 | 6.0 | 7.4 |

What the numbers show:

- From 9am to 6pm on weekdays, speeds stay within about 15% of the midday value on every corridor, and the slowest hour is usually 2 to 4pm, not a rush peak. At 8am the Park Slope avenues run anywhere from 2% faster than noon (7th Ave) to 11% slower (9th St); 5th Ave is 4.7 against 4.9. The one large dip is inbound Flatbush at 8am (B41, 23% slower), and that's on the neighborhood's edge.
- The real swing is day against night. After 7pm, speeds rise 30 to 50%.
- Weekend days are as slow as weekdays from late morning on.
- School dismissal does show up. At 2pm on school-year weekdays, 7th Ave (Union to 9 St) runs 4.3 mph against 4.9 in July and August, 12% slower. 7th Ave south is 13% slower. On 5th Ave, which has fewer schools on it, the same comparison gives 6%. So about 6 to 7 points of the 7th Ave dip are school traffic. Over that 0.61 mi segment, the extra is roughly 0.5 min for a bus. A car that drives one or two 7th Ave blocks loses seconds.

## Effect on routes

Method: I copied `src/engine/` into the scratchpad and changed only `dijkstra`, so that edge cost is `e.m × factor(segment, hour)` instead of `e.m`. The factor stays in meter units so the planner's tie-breaks (`gain × 15`, density) mean the same thing. Avenue blocks took the hourly profile of the matching bus corridor: 4th and 3rd Ave used 5th Ave's, Atlantic used B41 Flatbush's, and Dean/Bergen used B65's. Every other block kept factor 1, which is the router's 250 m/min. I planned 16 routes for each hour: 8 start points spread across Park Slope, on Tue Mar 9 and Wed Mar 10 2027, using default route settings and walk zones of 5/9/14 min. Each one was planned once by meters and once by time, with the same start time. I compared how long it takes to reach the 10th worth-checking curb, costed at that hour's speeds, and how many of the first 40 blocks the two routes share.

I ran two scenarios:

- Relative: avenues cost the same as side streets at midday, and only their hour-to-hour change counts. This isolates time of day.
- Bus speed: cars go at bus speed on avenues, against 9.3 mph on side streets. This overstates the avenue penalty and serves as an upper bound.

| Scenario, start time | Min to 10th curb, meters route | Saved by time costing, avg / max (min) | First-40-block overlap |
| --- | --- | --- | --- |
| Relative, 8:00 | 13.1 | -0.38 / 0.03 | 94% |
| Relative, 12:00 | 13.0 | 0.00 / 0.00 | 100% (check: same as meters) |
| Relative, 14:30 | 13.3 | 0.01 / 0.04 | 100% |
| Relative, 17:30 | 13.2 | -0.38 / 0.07 | 95% |
| Relative, 21:00 | 12.2 | -0.34 / 0.21 | 80% |
| Bus speed, 8:00 | 16.2 | 1.02 / 2.84 | 83% |
| Bus speed, 12:00 | 15.9 | 0.96 / 2.74 | 85% |
| Bus speed, 14:30 | 16.5 | 1.07 / 3.08 | 83% |
| Bus speed, 17:30 | 16.5 | 1.09 / 2.93 | 83% |

Avenue blocks make up about 28% of the meters driven on these routes.

Reading the table:

- Rush hour against midday, the difference is about 0.1 minute per route in both scenarios: 1.02 to 1.09 min saved at rush hour against 0.96 at noon under bus speed, and about 0 under relative. The routes are almost the same.
- Negative averages mean the time-costed route reached its 10th curb later. The planner picks the nearest curb greedily, so a cheaper next hop doesn't always lead to a faster sweep. A cost change this small just reshuffles ties.
- Under bus speed, about 1 min of a 16 min sweep (6%) is saved, and the saving is the same at every daytime hour. It comes from avenues being slower than side streets all day, which a static factor handles with no hourly table.

Assumptions and limits:

- Bus speed stands in for car speed. Buses stop and merge, and cars don't, so the true avenue penalty probably sits between the two scenarios.
- Side streets have no data and keep a constant pace. Double-parking at a school door on a side street, the case that prompted the dismissal idea, is invisible to every free source.
- Each corridor gets a single profile. Segments span 8 to 20 blocks, so a slow block averages out with the blocks around it.
- Routes were planned with default settings and no painted cells. Faces picked for each pass depend on the day's sweeping rules, so other days would give different routes but probably the same conclusion.

## Recommendation

Drop time-of-day costing. It would need a per-segment hourly table in `parkslope.json` and seconds-based costs throughout the planner, and it would save about 0.1 min per route at rush hour.

Don't build a school-dismissal penalty from this data. The 7th Ave dismissal effect is real but small, about 6 to 7% on a long segment, and the side-street pickup jams it was meant to catch aren't in any free dataset. Dodger's own drive traces would be the way to test it.

Drop the Barclays penalty. No free source separates event nights, and Barclays sits on the boundary's northern tip.

Follow-up worth considering: measure real block times from Dodger's own drives (avenue against side street, school blocks at 2:00-3:15 against other times). If avenues come out much slower than side streets, add one static avenue factor to the edge cost.

## If traffic costing ships: explaining and overriding it

Requirement (tracked in its own Backlog task, blocked by this one): drivers are told that Dodger uses traffic patterns and where they come from, the route says when an expected street was skipped or pushed later because of traffic, and the driver can add that street back or turn avoidance off. This section covers only what the router and dataset would need to support that.

How traffic costing changes a route today: `planRoute` visits every face in a pass and stops only at `maxRouteM`, which stays in meters. So traffic costing never drops a curb outright. It changes two things: the connecting blocks driven between curbs (`pathBefore`), and the order in which curbs are picked (the `pickScore` uses the costed distance). A curb disappears only when reordering pushes it past `maxRouteM`.

What the router would need:

- A meters-only baseline to compare against. Plan the route twice, once with costing off and once with it on, and compare the two. One `planRoute` call took about 20 ms in the spike, so a second call in the worker is cheap. Comparing two finished routes is simpler and more honest than trying to trace each cost change through the greedy planner.
- A per-face record of what traffic changed, as optional fields on `Route` (older saved routes lack them):
  - `pushedLater`: faces that are reached later than in the baseline, with how much later (meters or minutes along the drive) and the avenue blocks that made the difference.
  - `dropped`: faces that were in the baseline but fell past `maxRouteM`.
  - `avoided`: blocks on the baseline path that the traffic route drove around, each with its cost factor at that hour and the corridor profile it came from.
- Source attribution in the dataset. `parkslope.json` would carry each costed segment's profile id, plus a top-level record of the source (dataset name and ID, date range, build date), so the UI can say where the pattern comes from without hard-coding it.
- Override inputs on `RouteParams`:
  - `traffic: boolean` to turn costing off. That's the same plan as the baseline, so it costs nothing extra.
  - `keepFaces?: string[]`, the counterpart of the existing `skipFaces`, for streets the driver adds back. Those faces keep their baseline place in the pass order, and their own blocks are costed in meters.
- A materiality threshold. Report a change, and keep the traffic route, only when it saves real time, say at least 1 minute to the first worth-checking curbs. Below that, return the baseline. Otherwise the route would explain changes that are only reshuffled ties: in the spike, rush-hour costing moved 5–6% of the first 40 blocks while saving about 0.1 min, and sometimes made the sweep slower.
- Determinism. The explanation is only trustworthy if the same inputs give the same route, so the profile table's version should be stored on the saved route.

Does the override change the recommendation? No, it strengthens it. Time-of-day costing saves about 0.1 min per route at rush hour. With the threshold above, it would almost never pass, so the explanation and override work would ship for routes that look the same as today's. Without the threshold, drivers would be shown traffic reasons for changes that save nothing. The same requirements would apply to the static avenue factor in the follow-up, which saved about 1 min under the pessimistic assumption. If drive-trace measurements support that factor, this section is the router checklist for it.

## Reproducing

Scripts and downloads from this spike are in the session scratchpad, which isn't committed:

- `scripts/speeds.py <download dir>` computes the hourly tables from the `seg_B*.csv` downloads. Run it with `python3 -I`.
- `scripts/sim.ts <engine copy> <parkslope.json> <speeds_by_hour.json>` runs the route comparison with Node 24.
- Downloads are `kufs-yh3x` CSV extracts per route, filtered to the box lat 40.650–40.690, lng −73.998 to −73.962 (e.g. `https://data.ny.gov/resource/kufs-yh3x.csv?$where=route_id='B63' and ...`).
