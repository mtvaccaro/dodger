# Paid ads: an option next to the free plan

A plan only. No ad account exists, nothing has been spent, and nothing here runs until Matt chooses it. The free loops in [growth-loops.md](growth-loops.md) come first; ads are worth testing once a free post has shown which creative works, because the ad then boosts a known winner. All prices are from platform help pages and third-party guides found in December 2026; check each in the ad tool before spending.

## When to start

Start after two weeks of free posting, when at least one Reel has clearly beaten the others on landing visits. Before that, an ad tests the creative and the channel at once and can't tell you which failed.

## Channels

| Channel | Fit | Targeting | Minimum | Send people to |
|---|---|---|---|---|
| Meta (Instagram and Facebook) | Best. The audience is there and Reels creative already exists | ZIP codes for the covered neighborhoods: 11215, 11217 (Park Slope, Gowanus), 11238 (Prospect Heights), 11218 (Windsor Terrace), 11231 (Carroll Gardens, Red Hook), 11201 (Cobble Hill, Brooklyn Heights). Ages 25 and up. Placements: Reels and Stories | About $1 a day per ad set (Meta's floor is low; plan $10) | Landing page |
| Google Search | Good for intent. People search "alternate side parking today" every week | Brooklyn, or the same ZIPs. Keywords: "alternate side parking brooklyn", "asp suspended today", "alternate side parking today", "street cleaning park slope". Exact and phrase match only | None; plan $10 a day | `/asp/` for status searches (it answers the question, then offers Dodger); landing page for the rest |
| Reddit | Good fit, coarse geography. Community targeting (r/Brooklyn, r/parkslope, r/AskNYC) plus New York location | Region or city; ZIP targeting unconfirmed | $5 a day ([Stackmatix](https://www.stackmatix.com/blog/reddit-ads-minimum-spend)) | The sweep clock post (P1) as a promoted post, or the landing page |
| TikTok | Weaker for a Brooklyn-only test: minimums are high and small ZIP sets deliver thinly | ZIP targeting supported in the US ([TikTok](https://ads.tiktok.com/help/article/location-targeting)) | $20 a day per ad group, $50 a day per campaign ([TikTok](https://ads.tiktok.com/help/article/budget?lang=en)) | Landing page. Hold until citywide |
| Nextdoor ads | Possible later; skip for now | Neighborhood | Unpublished | — |

Meta objective: Traffic, optimizing for link clicks, because there is no Meta pixel today (see tracking). Once a pixel exists, switch to landing page views, then to a conversion event.

## Creative concepts

Each concept reuses an organic Reel that already exists or is drafted. Hooks scored with the copywriting skill's `headline_scorer.py` (plain, specific lines score 30 to 50 because the scorer rewards words the context file bans).

| Ad | Format | Hook on screen | Score | Source |
|---|---|---|---|---|
| A1 Dodge the ticket | 9:16 video, 12 s | Dodge the $65 ticket. Dodger reminds you before the sweep | 50 | R3 (three reminders) |
| A2 The night before | 9:16 video, 10 s | Your reminder at 8 PM the night before the sweep | 50 | R3, first frame held longer |
| A3 One drive | 9:16 video, 15 s | One drive to the block near home where you can stay longest | 30 | R1 (dusk drive) or R4 (route build) |
| A4 Holiday | Static, 4:5 and 9:16, run 2 days before each suspension only | No alternate side parking Wednesday. Dodger already knows | 30 | C1, one slide |
| A5 Move less | 9:16 video, 15 s | Move the car less. Plan one drive from the city's sign data | 30 | R4 |
| G1 Search ad | Text | Alternate side parking today in Brooklyn: status and your next sweep | 41 | `/asp/` |

Ad body text (Meta, under 125 characters so it isn't cut):

> One drive past the blocks where you can stay longest, then a reminder before the sweep. Brooklyn. Free to try.

Rules for every ad: no DOT, DSNY or city logos, and "Not affiliated with NYC DOT or DSNY" on the landing page (already there). No "never get a ticket", no open-space or guaranteed-spot claims, no days-legal numbers, nothing about cameras or enforcement. Say "free to try" or "free account", never "no signup".

## Test budget

| Phase | What | Daily | Length | Total |
|---|---|---|---|---|
| 1 | Meta: 2 ad sets (Park Slope ZIPs; the other covered ZIPs) x 3 ads (A1, A3, A5) | $10 per ad set | 7 days | $140 |
| 1 | Google Search: one campaign, the four keyword groups | $10 | 7 days | $70 |
| 2 | Reddit: P1 promoted, Brooklyn | $5 | 14 days | $70 |
| 2 | Meta: the winning ad at $20 a day; A4 on the two days before each suspension | $20 | 7 days | $140 |
| | Two-week test, if Matt runs all of it | | | $420 |

The smallest useful test is phase 1 Meta alone: $140.

## What to measure

Tag every ad link: `utm_source` (meta, google, reddit, tiktok), `utm_medium=paid`, `utm_campaign` (`test1`), `utm_content` (the ad id, such as `a1`), `utm_term` (the keyword, for Google).

| Number | Where | Formula |
|---|---|---|
| Cost per landing visit | Ad spend / `landing_page_viewed` with `utm_medium=paid` | Under $1.50 |
| Cost per Try Dodger click | Spend / `try_dodger_clicked` by `utm_source` | Under $5 |
| Cost per onboarded driver | Spend / `walkthrough_completed` by `first_utm_source` | Under $10 |
| Cost per signup | Spend / `signed_in` by `first_utm_source` | Under $15 |
| Cost per activated driver | Spend / first `spot_saved` (`first_time_activation`) by `first_utm_source` | Under $15 |

A small spend sheet (date, channel, ad, spend) joined by hand to the Mixpanel funnel is enough for a $140 test.

The iPhone caveat applies more to ads than to free posts: a Home Screen install starts with new storage and loses its first touch, so later steps undercount iPhone users. Judge ads first on cost per Try Dodger click, and treat later numbers as a floor.

## Kill or scale

| After | Kill when | Scale when |
|---|---|---|
| $30 on one ad | Link click-through under 0.8% on Meta (inference from typical benchmarks), or cost per landing visit over $2 | — |
| $70 on an ad set | Cost per Try Dodger click over $5 | Cost per Try Dodger click under $2.50: raise the budget 20% every 2 to 3 days |
| $140 on a channel | No activated drivers, or cost per activated driver over $15 | Cost per activated driver under $10: move the other channel's budget here |
| Any time | Frequency over 4 a week on Meta (the ZIPs are small; people tire of the same ad), or comments say the ad reads as gaming the system | — |
| Google, after $50 | Search terms report shows clicks from unrelated searches: add negatives, or stop | Status searches convert from `/asp/`: add more status keywords |

## Tracking still missing

| Gap | Why it matters | What it needs |
|---|---|---|
| Meta pixel and Conversions API | Meta can only optimize for clicks without them; with them it can find people who go on to sign up | Matt's OK; a privacy page and privacy note update (they list Mixpanel as the only analytics today, `src/ui/privacyText.ts`), naming Meta and what it receives; a consent decision for the site; code in `site/` and the app |
| Reddit pixel, TikTok pixel, Google Ads tag | Same, per channel | Same OK and privacy update. Can be skipped: UTMs and Mixpanel cover a small test |
| "How did you hear about Dodger?" in onboarding | Recovers the source for iPhone installs | Small app change (also in growth-loops gaps) |
| First touch carried into the account | When a person signs in on the Home Screen app, the landing page's UTMs could follow them | Check whether Mixpanel's identify on sign-in merges the browser device's profile; if not, send `first_utm_*` as person properties at sign-in |
| A spend sheet | Cost per step needs spend | A shared sheet, updated daily during a test |

Without any pixel, a test still works: optimize for clicks, measure in Mixpanel by UTM, and keep spend small.

## Decision for Matt

Run phase 1 Meta ($140 over 7 days) after the free posts pick a winner, or stay free for now. Separately: whether to add the Meta pixel, which needs a privacy page update first.
