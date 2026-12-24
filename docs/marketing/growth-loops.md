# Growth loops: near-free tactics that repeat

The core of the social plan ([social-plan.md](social-plan.md)). Each tactic here either repeats on a schedule from Dodger's own data or is built into the product, so it keeps working without paying anyone. Ranked by reach per hour of Matt's time. Reach figures are first guesses (inference) to replace with two weeks of real numbers. Paid ads are a separate option: [paid-ads.md](paid-ads.md).

Every tactic follows the context file: Brooklyn wording until it says citywide, no outcome numbers, no "curb", civic and pro-transit.

## Ranked

| Rank | Tactic | Mechanism | Matt's time | How we'd know it works |
|---|---|---|---|---|
| 1 | Suspension and snow-day posts | Interest in ASP spikes the evening before a holiday or after a 311 snow call. A templated post (T2, T3) goes to an IG Story, 2 or 3 Facebook groups, Nextdoor and any Reddit thread asking. Dodger already reads 311 every 30 minutes, so Matt hears first | 10 min per day, about 4 days a month plus snow | `landing_page_viewed` with `utm_content=s1`, `s2`, `s3` (the `/asp/` page loads the same script); Story link taps in Instagram Insights. Works if each one brings 50+ visits |
| 2 | "Comment your street" prompt | A Reel or carousel ends with "Comment your street and we'll reply with its sweep days." Matt looks the block up in Dodger and replies (T4). Comments and sends are what Instagram ranks on, every reply is a small demo, and people tag the neighbor they share a car with | 1 min per reply; cap at 20 a post | Comments per post against posts without the prompt; reach of prompted posts. Works if prompted posts get 2x the reach |
| 3 | Weekly street report | Every Sunday evening, one templated frame (T1): this week's suspensions or "ASP in effect all week", plus one fact from The Curb. Same day, same look, so people learn to look for it. Cross-posted to Threads, Bluesky and X | 10 min a week | Story replies and shares week over week; profile visits on Sundays. Works if Sunday reach grows four weeks running |
| 4 | Neighborhood sweep clocks | The Park Slope sweep clock, made for one new Brooklyn neighborhood at a time (Windsor Terrace, Prospect Heights, Carroll Gardens, Cobble Hill, then wider). Each map is a Reddit post in that neighborhood's sub, a pitch to its local outlet, a Reel (R2's format) and a printout for its block association. People share maps of their own block; one map feeds a week of posts | Agent work to build each map; Matt 45 min to post and pitch | `landing_page_viewed` with `page=sweep_clock` by `utm_source`; press pickups. Works if a map brings 300+ visits in its first week |
| 5 | Curb data stories pitched to press | One Curb story every three weeks, pitched with a template (T6) to the outreach list. Open-data finds are how NYC data projects reached the press before (I Quant NY's hydrant and parking-ticket stories) | 1 h per story to pitch, after it's written | Referral domains in `landing_page_viewed`; one pickup a month |
| 6 | Neighborhood seeding, one a week | A repeatable launch for each neighborhood: its sweep clock (4), one post in its sub and 2 groups, a printout for its block association, one sweep morning in person handing out cards, and a note to its outlet. Nextdoor and Citizen grew this way, deep in one place before the next | 3 to 4 h per neighborhood | `walkthrough_completed` from that neighborhood's UTMs; first spots saved there. Works if each neighborhood yields 20+ activated drivers in two weeks |
| 7 | Victory Lap share | Already built: after a spot saved from a drive, Share sends a video with "Parked with Dodger. Good until …" and a link. Prompt it once in captions ("Share your lap and tag us"); repost with written permission, street names cut | 5 min per repost | `lap_shared` count, and visits from shared links once the link carries a UTM (see gaps). Works if 5% of laps get shared |
| 8 | "Fixed it" posts | When a neighbor reports a block with This looks wrong and it's corrected, post a short note (T5) thanking them. It shows the data is maintained and invites more reports, which is the civic stance in public | 5 min each | `report_sent` going up after each post |
| 9 | Micro-creator and neighborhood-account swaps | No cash. Offer a local account (neighborhood meme or news pages, cleanup creators like @TrashTalkNYC, block associations) its own block's sweep map or an early neighborhood clock as content, posted as an Instagram Collab so it reaches both audiences. Barter only: the map, a mention, a printout | 30 min per partner to arrange | Reach and profile visits from each collab; UTM per partner (`utm_source=collab_<name>`). Works if a collab beats an average Reel 3x |
| 10 | Evergreen how-tos | Short answers people search on TikTok and YouTube: how ASP works, why the two sides differ, what a suspension means for meters, how to open Dodger in Safari. Posted once, found for months | 20 min each, one a week | Views after 30 days; search traffic in TikTok analytics |
| 11 | Shared-car invite (needs product work) | Two drivers on one car both need the move time. "Share this car's reminders" invites the second driver at the moment it matters. The strongest referral Dodger can build, with no reward needed | Product build | New installs from invite links; second accounts on one car |
| 12 | Monthly share card (needs product work) | From the gamification proposal: a card on the 1st with the month's moves, made on the phone, with no location on it. Wrapped's loop with a fixed monthly date | Product build | Card shares per active user; visits with `utm_source=card` |

Left out on purpose: leaderboards between neighbors (street spaces are shared), paid influencer deals, contests with prizes (they bring people from outside Brooklyn), and anything about cameras or enforcement.

## The weekly routine

| When | What | Time |
|---|---|---|
| Sunday | T1 weekly street report; batch two Reels for the week, one with the comment prompt | 50 min |
| Evening before a suspension | T2 Story and group posts | 10 min |
| Within an hour of a 311 snow call | T3 everywhere | 10 min |
| Daily, 10 minutes | Reply to street comments (T4) and Reddit threads | 10 min |
| Once a week | One neighborhood: post its sweep clock and pitch its outlet | 45 min |
| As they come | Fixed-it notes, lap reposts | 5 min each |

About two and a half hours a week, more on snow weeks.

## 10-minute templates

Each one is a saved Canva or Instagram template; Matt fills the brackets. All copy follows the context file and went through the copywriting skill.

T1. Weekly street report (Sunday 6 PM, Story and one feed frame)

> This week on the street, [dates]
> [ASP in effect every day this week / No alternate side parking [day], [holiday]. Meters [stay on / are off too]]
> [One fact from The Curb, with its source]
> Today's status any day: dodger.nyc/asp

T2. Suspension tomorrow (evening before, Story, groups, Nextdoor)

> No alternate side parking tomorrow, [day, date], [holiday]. Meters [stay in effect / are off too, it's a major holiday]. Source: NYC DOT. Next one: [date, holiday].

T3. Snow day (within an hour of 311)

> Alternate side parking is suspended [tomorrow, day, date], per 311. [Meters: what 311 says.] Dodger moves your reminders for you.

T4. Reply to "comment your street"

> [Street] between [cross street] and [cross street]: the [north/south/east/west] side is swept [day] [time], the other side [day] [time]. The sign on the block is the final word.

Only reply for blocks Dodger has rules for; for a "No rules on file" side, say there's no street-cleaning sign in the city's data and to check the sign.

T5. Fixed it

> Thanks to a neighbor who flagged [street] between [cross streets]: the sign changed and Dodger now has it right. If a block looks wrong, tap This looks wrong on it.

T6. Press pitch (email from Matt)

> Subject: [The finding, in one line, with the neighborhood]
>
> Hi [name], I read your piece on [their article]. I mapped [what] from NYC DOT's parking sign data: [one striking number]. The map is here: [Curb link]. Happy to share the data or make a version for [neighborhood]. I'm the publisher of The Curb, a data project from Dodger, a parking app I'm building in Brooklyn. Matt

## Measurement gaps to close (backlog proposals, code)

1. The Victory Lap share link is `dodger.nyc/` with no tag, so shares can't be counted as visits. Add `?utm_source=share&utm_medium=lap` to it.
2. No "How did you hear about Dodger?" question, so iPhone Home Screen installs lose their source (new storage, new first touch). A one-tap question in onboarding fixes most of that.
3. A saved Mixpanel funnel: `landing_page_viewed` to `try_dodger_clicked` to `walkthrough_completed` to `signed_in` to `spot_saved` (first), broken down by `first_utm_source`.
4. Per-neighborhood UTMs: `utm_campaign=<neighborhood>` on every seeding link, so tactic 6 can be judged neighborhood by neighborhood.

## Review after two weeks

Keep the three tactics with the most activated drivers per hour, drop the bottom two, and move their time to the winner. Activated means a first `spot_saved` with `first_time_activation`.
