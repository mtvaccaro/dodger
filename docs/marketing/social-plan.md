# Social plan: Dec 28, 2026 to Jan 10, 2027

One page. The core is the repeatable, near-free tactics in [growth-loops.md](growth-loops.md), ranked by reach per hour of Matt's time. Drafts: [drafts-dec28-jan10.md](drafts-dec28-jan10.md). Targets: [outreach.md](outreach.md). Paid option: [paid-ads.md](paid-ads.md). It builds on the Dec 21 social brief and acquisition plan (DODGER-168 and its notes) and changes what has moved since: the account wall, the dropped days-parked claim and the Instagram install problem. Nothing has been posted, sent or bought. Matt does every post himself.

## Goal

Get Brooklyn drivers who move for alternate side parking to open Dodger, save a first spot and keep their reminders. Followers and views don't count. A Reel seen by 300 people in Park Slope is worth more than 30,000 views from out of state.

Coverage: the app runs in all five boroughs, but the context file and landing page still say Brooklyn, so every claim does too. The Queens, Bronx and Manhattan posts are drafted and held until Matt updates the context file.

## Who we're reaching

Brooklyn residents who park on the street and move every week. They know the signs and their sweep day. What costs them is circling, moving two or three times a week, and the $65 ticket when they forget. In Park Slope most workers commute by transit (Brooklyn CB6), so a pro-transit, civic voice suits them. They read on a phone, often in the car or on the street.

Secondary: data-curious New Yorkers and local reporters, who share The Curb and bring press.

## Channels and why

| Rank | Channel | Why | Post as |
|---|---|---|---|
| 1 | Instagram Reels and Stories | Where Matt asked to start; Story link stickers and the bio link carry traffic; Reels reach non-followers. Sends (DMs to a friend) are Instagram's strongest reach signal in 2025 to 2026, and parking posts get sent to the person you share a car with | @dodger.nyc |
| 2 | Reddit: r/Brooklyn, r/parkslope, r/AskNYC | Drivers ask ASP questions there, and reporters read it. Open-data maps are the proven route to NYC press (I Quant NY's hydrant and parking-ticket finds; the Reddit neighborhood-borders map picked up by Time Out) | Matt, disclosed as the builder |
| 3 | Local press and newsletters | One story in Streetsblog, NY1, Patch or Park Slope Pulse outweighs weeks of posts. Pitch The Curb's data, never the app | Matt, as publisher of The Curb |
| 4 | TikTok | Same files as the Reels. TikTok's opt-in Local Feed (Feb 2026) ranks by location, so naming streets on screen helps | @dodger.nyc |
| 5 | Facebook groups, Park Slope Parents, Nextdoor | Neighbors already post daily ASP rules in groups like Sunset Park's. Suspension-day notices only, as a neighbor | Matt's personal account |
| 6 | Bluesky, Threads, X, LinkedIn, YouTube Shorts | Cross-posts. Bluesky for Curb charts; LinkedIn for the founder story and press | Brand, or Matt on LinkedIn |

What the comparable apps teach: Citizen and Nextdoor went deep in one city or neighborhood before expanding, and Citizen's first, provocative launch was pulled within weeks. Citymapper grew on open data with no ad spend. Too Good To Go's TikTok reach came from users filming their own moment, which for Dodger means a Victory Lap share, once real users post one.

## The Instagram and TikTok install problem

On iPhone, reminders need Dodger on the Home Screen from Safari. Instagram's and TikTok's in-app browsers can't do that. The app already shows an open-in-Safari screen there; the landing page doesn't. Free fixes, in order:

1. Send social traffic to pages that work in any browser: the landing page, `/asp/` and The Curb. Never link `/app/` directly.
2. Pin Reel R5, "On iPhone, open Dodger in Safari to get reminders", to the grid, and repeat the line in every caption.
3. Offer the calendar as the fallback in captions.
4. For TikTok, say "search dodger.nyc in Safari": TikTok's browser has no reliable way out.
5. Backlog proposals (code, not in this plan): on the landing page, detect Instagram and TikTok in-app browsers and show "tap ••• then Open in external browser"; try `instagram://extbrowser/` behind a tap, since `x-safari-https://` stopped working in Instagram's browser in mid-2025; add "email me the link", because Mail opens links in Safari. The scheme is undocumented, so keep the manual steps as the fallback.

Measure it: `install_prompt_shown` with `surface: in_app_browser`, against `landing_page_viewed` with `utm_source=ig` or `tiktok`.

## Content pillars

| Pillar | What | Share |
|---|---|---|
| Today on the street | Suspension days, snow days, the 2027 calendar, dodger.nyc/asp. Useful with no app at all | 30% |
| Follow the broom | The Curb's data: the sweep clock, two sides on different days, avenues first | 25% |
| One drive | The product: the 3D drive clips in `site/media/`, the first route build, the three reminders, recorded with the drive simulator | 30% |
| Move on time | Civic: moving on time lets the sweeper reach the whole block; This looks wrong corrections; how-tos such as opening Dodger in Safari | 15% |

User wins wait until real users share them, with their permission.

## How often

| Channel | Cadence |
|---|---|
| Instagram | 3 Reels and 1 carousel a week; a Story on every suspension or snow day; trial Reels once the account has 200 followers |
| TikTok | The same Reels, same days |
| Reddit | One post a week at most, each in a different sub; answers any time |
| Facebook groups, Nextdoor | Suspension and snow days only, one post per group per week at most |
| Press | Two pitches a week for the first two weeks, then one per new Curb story |
| Bluesky, Threads, X, LinkedIn | Cross-posts; one LinkedIn post every other week |

About two hours a week for Matt: Sunday batch (record two clips, cut, write captions), five minutes per day-of Story, 20 minutes of replies.

## What to measure

Every link uses `utm_source` (ig, tiktok, reddit, fb_group, nextdoor, bsky, threads, x, linkedin, press), `utm_medium=social`, `utm_campaign` (w1, w2, snow, queens) and `utm_content` (the post id). Mixpanel events, all in `docs/tracking-plan.md`:

| Stage | Event | Two-week target (a first guess) |
|---|---|---|
| Visit | `landing_page_viewed` by `utm_source` and `page` (landing, curb, sweep_clock; the `/asp/` page loads the same script) | 1,500 from social |
| Intent | `try_dodger_clicked` by `utm_source` | 250 |
| Instagram friction | `install_prompt_shown` with `surface: in_app_browser`, then `install_added_to_home_screen` | Watch the drop |
| Onboarded | `walkthrough_completed`, by `first_utm_source` | 120 |
| Account | `signed_in` and `account_wall_signed_in` | Watch wall drop-off: `account_wall_left` against `account_wall_shown` |
| Activated | `spot_saved` with `first_time_activation` | 50 |
| Kept | `reminder_created`, then `reminder_opened` | 60% of activated with a reminder |

Caveat: an iPhone Home Screen install starts with new storage, so its first touch is lost until the person signs in. Judge each channel at the landing page (visit to Try Dodger) until accounts link the two. One saved Mixpanel funnel, broken down by `first_utm_source`, is enough.

## What it costs

$0. Free tools: iPhone screen recording, the drive simulator, CapCut or iMovie, Meta Business Suite for scheduling.

Paid options, separate and only if Matt chooses. The full ads plan, with targeting, creative, kill and scale rules and the missing tracking, is [paid-ads.md](paid-ads.md). Quick options:

| Option | Cost | What it buys | Stop when |
|---|---|---|---|
| Boost the best Reel, Brooklyn radius, from a browser | $5 a day for 14 days, $70 | Roughly 40 to 120 clicks at $0.60 to $1.80 | Cost per activated driver over $15 |
| Reddit promoted post (P1), Brooklyn | $5 a day for 14 days, $70 | Roughly 50 to 120 clicks | CTR under 0.3% |
| Freelance Reel editor | About $25 to $40 a clip | Polished Reels from Matt's raw clips | Edited Reels don't beat his own |

## Decisions for Matt

1. Coverage wording: update the context file to citywide so the held Queens, Bronx and Manhattan posts and pitches can run, or stay with Brooklyn.
2. Approve the in-app browser backlog task (landing page open-in-Safari prompt).
3. $0 only, or the phase 1 Meta test in paid-ads.md ($140 over 7 days), and whether to add the Meta pixel (needs a privacy page update first).
4. Whether the r/parkslope founder post already ran.
5. Approve the first two press pitches: Kevin Duggan at Streetsblog and Park Slope Pulse, both with the sweep clock.
