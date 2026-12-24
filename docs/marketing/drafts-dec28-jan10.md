# Social drafts: Dec 28, 2026 to Jan 10, 2027

Ready for Matt to post by hand. Nothing here has been posted, scheduled or sent. Plan and reasons: [social-plan.md](social-plan.md). Outreach: [outreach.md](outreach.md).

Read before posting:

- Every link carries a UTM tag. Pattern: `utm_source` (ig, tiktok, reddit, fb_group, nextdoor, threads, bsky, x), `utm_medium=social`, `utm_campaign` (`w1` for Dec 28 to Jan 3, `w2` for Jan 4 to 10), `utm_content` (the post id below, such as `r1`).
- Social links go to the landing page, the status page or The Curb, never straight to `/app/`. On iPhone, Instagram's and TikTok's browsers can't add Dodger to the Home Screen, and the landing page works in any browser.
- Coverage wording follows the context file: Brooklyn. Queens, Bronx and Manhattan posts are drafted at the end and held until the context file says citywide.
- Meters: on Jan 1 (a major legal holiday) meters are suspended too. On Jan 6 meters stay in effect. Check NYC DOT's page the day before either post.
- Recording safety: record from a public point with `?plan=`, never Matt's home. No plates, faces, notifications or the address box in frame.
- Hook scores are from the copywriting skill's `headline_scorer.py`. It rewards hype words and questions the context file bans, so plain, specific hooks land at 30 to 61. The context file wins.

## The calendar

| Date | Post | Channels |
|---|---|---|
| Mon Dec 28 | R1 Reel: the dusk drive | IG, TikTok, Shorts, Threads |
| Tue Dec 29 | C1 Carousel: every 2027 suspension | IG, Threads, Bluesky |
| Tue Dec 29 | P1 Reddit data post: the sweep clock | r/Brooklyn |
| Wed Dec 30 | R2 Reel: sweep rush hour | IG, TikTok, Shorts |
| Thu Dec 31 | S1 Story and G1 group post: no ASP or meters Jan 1 | IG Story, FB groups, Nextdoor, X, Bluesky |
| Sat Jan 2 | R3 Reel: three reminders | IG, TikTok, Shorts |
| Mon Jan 4 | R4 Reel: the first route build | IG, TikTok, Shorts, Threads |
| Mon Jan 4 | P2 Reddit founder post | r/parkslope (skip if it already ran) |
| Tue Jan 5 | S2 Story and G2 group post: no ASP Jan 6 | IG Story, FB groups, Nextdoor, X, Bluesky |
| Wed Jan 6 | R5 Reel: how to open Dodger in Safari | IG, TikTok |
| Thu Jan 7 | C2 Carousel: two sides, two days | IG, Bluesky |
| Sat Jan 9 | R6 Reel: both sides of the block | IG, TikTok, Shorts |
| Sun Jan 10 | F1 Founder post | LinkedIn, Bluesky |
| Any day | S3 snow-day Story, A1 answer template | As needed |

Instagram bio, set once:

> Alternate side parking in Brooklyn. One drive to a block where you can stay longest, and a reminder before the sweep. Not affiliated with NYC DOT or DSNY.
>
> Link: `https://dodger.nyc/?utm_source=ig&utm_medium=social&utm_campaign=w1&utm_content=bio` (change `w1` to `w2` on Jan 4)

## Reels and TikToks

All 9:16, 1080 x 1920, captions burned in, no voiceover needed. Post the same file to TikTok with the text overlay added in the TikTok editor so it reads as native. Tag the location Park Slope or Brooklyn.

### R1. The dusk drive (Mon Dec 28)

Hook on screen, first frame: **Good until Monday 9:00 AM on President Street** (score 50)

Source: `site/media/drive-dusk.mp4` (12 s loop, already on the landing page). No new recording.

| Time | Picture | Text on screen |
|---|---|---|
| 0 to 2 s | Dusk 3D drive, car moving down the block | Good until Monday 9:00 AM on President Street |
| 2 to 8 s | Drive continues past blocks | One drive past the blocks near home where you can stay longest |
| 8 to 12 s | End frame: `site/screens/10-parked.jpg` (parked card) | Then a reminder before the sweep. dodger.nyc |

Caption:

> One drive past the blocks near home where you can stay longest, best first. Park, tap Save spot, and Dodger reminds you at 8 PM the night before the sweep.
>
> Alternate side parking in Brooklyn, from NYC DOT's sign data. Free to try for a day, then a free account. Link in bio.
>
> The posted sign always wins.

Hashtags (3 at most): #brooklyn #parkslope #alternatesideparking

### R2. Sweep rush hour (Wed Dec 30)

Hook: **Tuesday at 11:30 AM is Park Slope's sweep rush hour** (score 50)

Record: phone screen recording of `https://dodger.nyc/curb/sweep-clock/`, tap Play the week, let it run to Tuesday 11:30 AM.

| Time | Picture | Text on screen |
|---|---|---|
| 0 to 2 s | Map at Monday 7 AM | Tuesday at 11:30 AM is Park Slope's sweep rush hour |
| 2 to 9 s | The clock plays through Monday into Tuesday | Every half hour, the blocks that are off limits light up |
| 9 to 12 s | Freeze on Tuesday 11:30 AM, counter in view | 76 block sides at once. About 7.6 miles of street |
| 12 to 14 s | Hold | Map: The Curb, from NYC DOT sign data |

Caption:

> We put every street-cleaning sign in Park Slope on one clock. The busiest half hour of the week is Tuesday from 11:30 AM, when 76 block sides are off limits at once. Before 9 AM it's almost all avenues; by late morning the side streets.
>
> Play the whole week: dodger.nyc/curb (link in bio). Signs change, so the sign on your block is the final word.

### R3. Three reminders (Sat Jan 2)

Hook: **Three reminders before the sweep: 8 PM, 45 minutes, 10 minutes** (score 55)

Record on the dev server or a Vercel preview: `/app/?saved=drive&push=on` saves a spot from a drive, then open Reminders with `?panel=alerts`. For the notification frames, screen-record the landing page's "Here's your week" section on a phone, where the three notifications are drawn, or capture real reminders on a test phone during an actual sweep window.

| Time | Picture | Text on screen |
|---|---|---|
| 0 to 2 s | Lock screen style notification: Move your car by 9:00 AM tomorrow | 8 PM the night before |
| 2 to 5 s | Sweeper in 45 minutes. Your route is ready | 45 minutes before, with the next route ready |
| 5 to 8 s | 10 minutes left | 10 minutes before |
| 8 to 11 s | Parked card, Good until | dodger.nyc |

Caption:

> Dodger reminds you three times before the sweep: at 8 PM the night before, 45 minutes before with your next route ready, and 10 minutes before. Holidays and suspensions through 2027 are built in, so a reminder doesn't go off on a day there's no sweep.
>
> On iPhone, add Dodger to your Home Screen from Safari to get reminders. Or add them to your calendar. Link in bio.

### R4. The first route build (Mon Jan 4)

Hook: **The first open space you pass is the best one left** (score 41)

Record with the drive simulator, as the sim's own page describes: on the dev server open `/app/sim.html`, tap Park Slope. In the Dodger tab, add `&build=first` to the URL if the first build doesn't run, tap Find a spot, let the route build explain itself, then Start driving at 2x. Phone-size window; crop to 9:16.

| Time | Picture | Text on screen |
|---|---|---|
| 0 to 2 s | Find a spot tapped | The first open space you pass is the best one left |
| 2 to 8 s | Route build: reading, ruling out (red), ranking (yellow) | Dodger reads every sign within your walk and ranks each side of each block |
| 8 to 13 s | Route drawn, best blocks first, "Good for" times visible | Then plans one drive past the best blocks first |
| 13 to 16 s | Start driving, the drive view rolling | It can't see open spaces. Nobody can. It knows which ones are worth stopping for |
| 16 to 18 s | End card | dodger.nyc |

Caption:

> Tap Find a spot and Dodger orders the drive so you pass the blocks with the longest stay first. Take the first open space you see and it's the best one available right now.
>
> Built from NYC DOT's record of every parking sign in the neighborhoods it covers: 8,193 signs and 1,816 hydrants. Brooklyn, in beta. Link in bio.

### R5. How to open Dodger in Safari (Wed Jan 6)

Hook: **On iPhone, open Dodger in Safari to get reminders** (score not needed: it's an instruction, not a headline)

Why: anyone tapping the bio link inside Instagram lands in Instagram's browser, which can't add a web app to the Home Screen. This Reel answers that before they hit it. Pin it to the profile grid.

Record on an iPhone: Instagram profile, tap the bio link, tap the menu in the in-app browser, tap Open in external browser (the label varies by Instagram version; record what the current app shows), Safari opens dodger.nyc, Try Dodger, Share, Add to Home Screen.

| Time | Picture | Text on screen |
|---|---|---|
| 0 to 2 s | Bio link tapped | On iPhone, open Dodger in Safari to get reminders |
| 2 to 5 s | Menu, Open in external browser | Tap the menu, then open in your browser |
| 5 to 8 s | Safari, Try Dodger | In Safari, tap Try Dodger |
| 8 to 12 s | Share, Add to Home Screen | Share, then Add to Home Screen |
| 12 to 14 s | Home Screen icon | Reminders work from here (iOS 16.4 or later) |

Caption:

> Instagram's browser can't add Dodger to your Home Screen, and on iPhone that's where reminders come from. Open the link in Safari, tap Share, then Add to Home Screen. Takes four taps.
>
> On Android, Chrome offers to install it. Rather not install? Add reminders to your calendar instead.

TikTok version: TikTok's browser has no reliable way out, so the TikTok cut replaces the menu step with "Search dodger.nyc in Safari" and keeps the rest.

### R6. Both sides of the block (Sat Jan 9)

Hook: **On 159 of 218 Park Slope blocks, the two sides sweep on different days** (score 46)

Source: `site/media/drive-map.mp4` (the drive on the map, showing each side's next sweep), then a still from the sweep clock article's "Each side gets its own day" section.

| Time | Picture | Text on screen |
|---|---|---|
| 0 to 3 s | Map drive, both sides labeled | On most Park Slope blocks, the two sides sweep on different days |
| 3 to 8 s | Drive continues | 159 of 218 blocks swept on both sides |
| 8 to 12 s | Parked card | Dodger shows the next sweep on both sides before you stop |

Caption:

> The neighbor across the street is often on a different sweep day than you. On 159 of the 218 Park Slope blocks swept on both sides, each side has its own day (The Curb, from NYC DOT signs, December 2026). Dodger's drive shows the next sweep on both sides, so you can pick the side that stays legal longer.
>
> If your block looks wrong in Dodger, tap This looks wrong and we'll check it against the sign.

## Carousels

### C1. Every 2027 suspension (Tue Dec 29)

Hook, slide 1: **Every 2027 alternate side parking suspension in one list** (score 50)

Slides, 1080 x 1350, Dodger dark slate with yellow only for the date. No small labels above headings.

1. Every 2027 alternate side parking suspension in one list
2. January: Fri Jan 1 New Year's Day (meters off too). Wed Jan 6 Three Kings' Day. Mon Jan 18 Martin Luther King Jr. Day
3. February: Feb 5 Lunar New Year's Eve, Feb 6 Lunar New Year, Feb 7 Losar, Feb 10 Ash Wednesday, Feb 12 Lincoln's Birthday, Feb 15 Washington's Birthday
4. March and April: Mar 9 and 10 Eid al-Fitr, Mar 23 Purim, Mar 25 Holy Thursday, Mar 26 Good Friday, Apr 22 and 23 Passover, Apr 28 and 29 Passover (7th and 8th days) and Orthodox Holy Thursday, Apr 30 Orthodox Good Friday
5. May and June: May 6 Ascension, May 16 and 17 Eid al-Adha, May 31 Memorial Day (meters off too), Jun 11 and 12 Shavuot, Jun 18 and 19 Juneteenth
6. July to September: Jul 4 and 5 Independence Day (meters off too), Aug 12 Tisha B'Av, Aug 15 Assumption, Sep 6 Labor Day (meters off too)
7. October and November: Oct 2 and 3 Rosh Hashanah, Oct 11 Columbus Day and Yom Kippur, Oct 16 and 17 Succoth, Oct 23 Shemini Atzereth, Oct 24 Simchas Torah, Oct 28 Diwali, Nov 1 All Saints' Day, Nov 2 Election Day, Nov 11 Veterans Day, Nov 25 Thanksgiving (meters off too)
8. December: Dec 8 Immaculate Conception, Dec 24 and 25 Christmas (meters off on the 25th), Dec 31 New Year's Day observed
9. Snow days and emergencies get announced by 311. Dodger reads 311's status and moves your reminders. dodger.nyc/asp shows today's answer

Before posting, check each date and the meters notes against NYC DOT's published 2027 calendar (the list is copied from `src/engine/calendarData.ts`, which was built from it). Easter Sunday is left off because there's no sweeping on Sundays.

Caption:

> Save this. Every day alternate side parking is suspended in 2027, from NYC DOT's calendar. On the six major legal holidays meters are suspended too; on the rest, meters stay in effect.
>
> Dodger has all of these built in, so it won't remind you to move on a day there's no sweep. Today's status, any day: dodger.nyc/asp (link in bio).
>
> Not affiliated with NYC DOT.

Bluesky and Threads: post slides 1, 2 and 9 with the same caption, link `https://dodger.nyc/asp/?utm_source=bsky&utm_medium=social&utm_campaign=w1&utm_content=c1`.

### C2. Two sides, two days (Thu Jan 7)

Hook: **Your side of the street and the other side keep different clocks** (score 30; kept because it's the clearest plain line)

Slides:

1. Your side of the street and the other side keep different clocks
2. On 159 of 218 Park Slope blocks swept on both sides, each side has its own day. That's 73%
3. The avenues go first: before 9 AM, 102 of the 148 block sides with an early window are on an avenue
4. Six days a week: 127 block sides get swept every day but Sunday. 100 are on avenues
5. Full map and method: dodger.nyc/curb. Source: NYC DOT parking signs, December 17, 2026. The sign on the block is the final word

Caption:

> More from mapping every street-cleaning sign in Park Slope. If you've ever crossed the street at 8:58 AM, this is why. Full story at dodger.nyc/curb.

## Stories (day-of)

One template per kind, so each takes five minutes. Every Story gets a link sticker.

### S1. No ASP or meters, New Year's Day (Thu Dec 31, 6 PM)

Frame: **No alternate side parking tomorrow, Friday, Jan 1** (score 50)

Second line: New Year's Day is a major legal holiday, so meters are off too. Signs in effect seven days a week still apply.

Link sticker: "Today's status" → `https://dodger.nyc/asp/?utm_source=ig&utm_medium=social&utm_campaign=w1&utm_content=s1`

### S2. No ASP, Three Kings' Day (Tue Jan 5, 6 PM)

Frame: **No alternate side parking Wednesday, Jan 6, Three Kings' Day** (score 50)

Second line: Meters stay in effect. Source: NYC DOT.

Link sticker: `https://dodger.nyc/asp/?utm_source=ig&utm_medium=social&utm_campaign=w2&utm_content=s2`

### S3. Snow day, reactive (post within an hour of 311)

Frame: **Alternate side parking is suspended tomorrow, [day, date], per 311**

Second line: Dodger moves your reminders for you. Check meters on 311.

Link sticker: `https://dodger.nyc/asp/?utm_source=ig&utm_medium=social&utm_campaign=snow&utm_content=s3`

Post only what 311 says, in its words. Same text to X, Bluesky and the FB groups that allow it.

## Reddit

Read each sub's sidebar and the last month of posts by hand first (Reddit blocks automated reading). Post from Matt's own account, say he built Dodger, and stay to answer comments for the first two hours.

### P1. r/Brooklyn: the sweep clock (Tue Dec 29)

Title: **I mapped when the street sweeper reaches every block in Park Slope, from DOT's sign data**

> I got curious why my block's sweep never matches the block over, so I took NYC DOT's parking sign records for Park Slope and put every street-cleaning window on one clock.
>
> A few things that surprised me:
>
> - Tuesday 11:30 AM is the busiest half hour of the week: 76 block sides off limits at once, about 7.6 miles of street.
> - Before 9 AM it's almost all avenues (102 of the 148 block sides with an early window). Side streets get swept later in the morning.
> - On 159 of the 218 blocks swept on both sides, the two sides are swept on different days.
>
> The map plays through the week: https://dodger.nyc/curb/sweep-clock/?utm_source=reddit&utm_medium=social&utm_campaign=w1&utm_content=p1
>
> It's built from the signs as of Dec 17, so if your block looks off, tell me which one and I'll check it. Happy to do another neighborhood next if people want one.
>
> Disclosure: I built this as part of a parking app I'm making, Dodger. The map works without it.

### P2. r/parkslope: the founder post (Mon Jan 4; skip if a founder post already ran)

Title: **I built a free web app for alternate side parking in the neighborhood. Looking for people to break it**

> I live in the neighborhood and move my car for ASP like everyone else. I built Dodger from NYC DOT's sign data: you pick where you want to park near (home by default) and how far you'll walk, and it plans one drive past the blocks where you can stay longest, best first. When you park, it reminds you at 8 PM the night before your sweep, then 45 and 10 minutes before. Holiday suspensions are built in, and it checks 311 for snow days.
>
> What it can't do: see open spaces. Nobody has that data. It just knows which blocks are worth stopping on.
>
> It's free to try for a day, then asks for a free account (email and a code) so your spot and reminders carry between phones. On iPhone, open it in Safari and add it to your Home Screen for reminders.
>
> https://dodger.nyc/?utm_source=reddit&utm_medium=social&utm_campaign=w2&utm_content=p2
>
> What I'd love: tell me when a block is wrong (there's a This looks wrong button on every block), or when the route sends you somewhere silly. The posted sign always wins.

### A1. Answer template for "Is ASP suspended tomorrow?" threads (r/AskNYC, r/nyc daily threads, any day)

> Not tomorrow / Yes, [holiday] (per NYC DOT's calendar). Meters [stay in effect / are off too, it's a major holiday]. 311's status page and @NYCASP on X have the official answer; I also keep a one-page version at dodger.nyc/asp (I built it).

Use only when the answer is useful by itself. In r/nyc, skip the link unless the sidebar allows it.

## Facebook groups and Nextdoor

Matt's personal account, as a neighbor. Only in groups whose rules allow it, at most one post per group per week. No app pitch in the post; the link goes to the status page.

### G1. New Year's Day (Thu Dec 31)

> Heads up for anyone parked on the street: no alternate side parking tomorrow, Friday Jan 1. It's a major legal holiday, so meters are off too. Signs that are in effect seven days a week still apply. Next suspension is Wednesday Jan 6 (Three Kings' Day), when meters stay on. Source: NYC DOT's calendar. Today's status is also at dodger.nyc/asp

### G2. Three Kings' Day (Tue Jan 5)

> No alternate side parking tomorrow, Wednesday Jan 6, for Three Kings' Day. Meters are still in effect. After that the next one is Monday Jan 18 (MLK Day). Source: NYC DOT. Status any day at dodger.nyc/asp

Nextdoor: same text with the link removed unless someone asks.

## Founder post

### F1. LinkedIn and Bluesky (Sun Jan 10)

> Two weeks into Dodger's beta in Brooklyn. Dodger reads NYC DOT's record of every parking sign, plans one drive past the blocks where you can stay longest, and reminds you before the next sweep.
>
> What I've learned so far: [replace with two real things from the beta: a block a neighbor corrected, a bug fixed, a question people keep asking].
>
> New York writes 1.77 million street-cleaning tickets a year (NYC Open Data, July 2025 to June 2026), at $65 each. Most of those are people who know the rules and lost track of the day. That's the problem I'm working on.
>
> If you park on the street in Brooklyn, try it and tell me what's wrong: https://dodger.nyc/?utm_source=linkedin&utm_medium=social&utm_campaign=w2&utm_content=f1

The sentence "Most of those are people who know the rules and lost track of the day" is an inference, not data. Cut it, or keep it as Matt's own view in the first person ("My guess is most of those...").

## Held until the context file says citywide

The app works in all five boroughs, but the context file and the landing page still say Brooklyn. Once Matt updates them, these go out, one per sub, each read against the sidebar first.

### H1. r/astoria (and r/queens, r/jacksonheights, r/ridgewood with the neighborhood swapped)

Title: **Made a free web app for alternate side parking. Now covers Astoria; need locals to tell me where it's wrong**

> I built Dodger for my own street in Brooklyn and just expanded it to Queens. It reads NYC DOT's sign data, plans one drive past the blocks where you can stay longest near where you want to park, and reminds you before the sweep.
>
> Fair warning for Queens: a lot of blocks have no street-cleaning sign in DOT's data. Dodger marks those "No rules on file" and never shows them as safe, so check the sign. If you see a block it gets wrong, there's a This looks wrong button.
>
> Free to try for a day, then a free account. https://dodger.nyc/?utm_source=reddit&utm_medium=social&utm_campaign=queens&utm_content=h1

### H2. r/bronx, r/UpperWestSide, r/harlem, r/StatenIsland

Same shape as H1 with the borough swapped, and the No rules on file line kept wherever the share of unsigned blocks is high (the Bronx and Staten Island).

## Brand review

Checked with `marketing:brand-review` against `.claude/product-marketing-context.md`.

| Check | Result |
|---|---|
| "Curb" | Not used, except The Curb as the publication name and its URL |
| Claims | Only context file proof points (1.77 million tickets, $65, 8,193 signs and 1,816 hydrants in the covered neighborhoods, suspensions through 2027) and The Curb's published Park Slope figures with their source |
| Days legal or moves saved | None. The 6.1 and 2.8 figures are not used anywhere |
| Account | Said plainly: free for a day, then a free account. Never "no signup" |
| Live availability | R4 and P2 say Dodger can't see open spaces |
| Privacy | No privacy claims at all |
| Adversarial framing | None. No beating tickets, DSNY or the city; no cameras. Suspension posts credit DOT and 311 |
| Affiliation | Bio and C1 say not affiliated with NYC DOT |
| Banned words and forms | No hype words, exclamation points or eyebrow labels. Rhetorical questions: none in copy (the status page's own title is a question and is quoted as a name only) |
| Fixed in review | Earlier drafts said meters stay on for Christmas and New Year's. On major legal holidays they're off. Corrected in S1, G1 and C1 |
| Flag for Matt | F1's line about why people get tickets is an opinion; keep it first person or cut it |
| Flag for Matt | P2 says "I live in the neighborhood": change it if that isn't how he wants to be placed |
