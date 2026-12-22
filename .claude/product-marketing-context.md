# Dodger product and voice context

Read this before writing or reviewing any Dodger copy, in the app or on the site. The ux-copy and copywriting skills both point here. Where this file and a skill disagree, this file wins.

## Product

Dodger is a phone web app for alternate side parking in Brooklyn: Park Slope and the neighborhoods around it, from Cobble Hill and Carroll Gardens to Prospect Heights and Windsor Terrace. On the site, say Brooklyn. You pick where you want to park near (home by default). Dodger plans one drive past the blocks with the longest stay within your walk, best first, so the first open space you pass is the best one available. It then reminds you before the next sweep: at 8 PM the night before, 45 minutes before with the next route ready, and 10 minutes before.

It runs in the browser. On iPhone it has to be added to the Home Screen for reminders (iOS 16.4+). Android can install it. The fallback is a calendar export.

It does not know which spaces are open. Nobody has that data. Never imply it does.

## Audience

Brooklyn residents who park on the street and move for alternate side parking every week. They know the signs and the sweep days already. Their pain is the time spent circling, moving two or three times a week, and the $65 ticket when they forget. They're reading on a phone, often outside or in the car.

## Proof points (use only these, with the source nearby on the site)

- The best block within a five-minute walk stays legal 6.1 days on average, against 2.8 for a typical block (measured from 7 PM, from the city's sign data). Say "about 6 days" when the source isn't next to it.
- New York writes 1.77 million street-cleaning tickets a year (NYC Open Data, July 2025 to June 2026).
- The street-cleaning fine is $65.
- 8,193 parking signs and 1,816 hydrants across the neighborhoods Dodger covers (NYC DOT, NYC Open Data).
- Every scheduled ASP suspension through 2027 is built in.
- No testimonials or usage numbers exist yet. Don't invent any, even as placeholders that could ship.

## Claims to avoid

- Dodger is free to try for a day with no account. After that, finding a spot, driving a route and saving a spot need a free account (an email and a 6-digit code), with no way to skip; the parked spot, its reminders and Stats keep working without one. Say the account is free. Don't market Dodger as needing no account or signup. This wall is a deliberate exception to the rule that every ask has a way out.
- Don't promise live availability, guaranteed spots, or "never get a ticket". The posted sign always wins.
- Dodger is pro-transit. Never frame transit, bike lanes or the city as the enemy. The enemy is the guesswork.
- Dodger is civic-minded: it helps people follow the rules with less hassle, move on time and keep streets clean. Wanting to avoid a ticket, a sticker or a tow is fine and is what the rules are for: "Dodge the ticket" and "skip the $65 ticket" are on-message (Matt, Dec 21). What's off-message is beating enforcement, loopholes or gaming the system. Ticket features are about knowing and paying on time, and a dispute is about due process and accurate records, never "beat your ticket". Treat the city, DSNY, transit and neighbors as partners; when city data shows a problem, suggest a fix rather than a gotcha.
- Not affiliated with NYC DOT or DSNY; never imply it.
- No offline or works-without-signal promise (Matt, Dec 21). Don't say routes, countdowns or reminders keep working in a garage, a dead zone or without signal.
- Privacy: describe only what Dodger does today, in the present tense ("Today, GPS stays on the phone"). Make no promises about what it will or won't do later. The privacy note (`src/ui/privacyText.ts`, `/privacy/`) holds the current facts.

## Voice

Plain, specific, a little dry. It should sound like a neighbor who has the data. Short sentences, concrete nouns (street names, times, dollar amounts), active verbs.

- Lead with the answer or the action. No preamble.
- Specific over vague: "legal until Thursday 11:30 AM", not "a great spot".
- No filler or hype words: "great", "optimal", "seamless", "peace of mind", "takes the guesswork out", "smart", "leverage", "robust".
- No rhetorical questions, punchy fragments, formulaic triples, "not X but Y" contrasts, or dramatic em dashes. A heading that labels a real choice ("Somewhere else?") is fine.
- No exclamation points.
- Sentence case for headings, buttons and labels.
- No small uppercase kicker labels above headings.
- Errors say what happened and what to do next, in that order. Never show raw error text.
- Buttons say the action ("Save spot", "Not parked"), never "Yes"/"No"/"OK"/"Submit".

## Glossary

Never write "curb" in product or site copy (Matt, 2026-12-20). Say block or street, and "side" when the side matters. Keep it short and plain.

| Use | For | Not |
|---|---|---|
| Spot | Where you park or parked | Space (except for "open space") |
| Side (of the street), or just block | One side of one block | Curb (never, anywhere), block face |
| Block | The street between two corners | |
| Reminders | Notifications and calendar events about moving | Alerts, pings |
| Until | Legal through a time ("Good until Tue 9:00 AM") | Till |
| Good for 5d 11h | How long a block stays legal | Runway |
| Find a spot | Starting a drive, and planning again from Route options | New route, Plan a drive |
| Route options | The panel that changes the goal, where to park near and meters | More options |
| Save spot | Saving where you parked | Save this spot |
| Moved the car | Leaving a spot (card and notification button) | I moved it, I moved the car |
| This looks wrong | Reporting a block's rules | Report a problem |
| Longest stay | The goal of staying put as long as possible | Stays legal longest, max runway |
| Sweep, sweeper | Street cleaning | Broom (fine in the brand line only) |
| Alternate side parking | First mention on any page; ASP after | |

## Where copy lives

- App: `src/ui/`, notifications in `src/engine/reminders.ts`, notification buttons in `public/push-sw.js`, calendar text in `api/ics.js`.
- Site: `site/index.html` (landing page, FAQ in its script), `site/curb/` (The Curb, editorial).
- Latest audit: `docs/copy-audit.md`.
