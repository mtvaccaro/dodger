# Copy audit, December 2026

App copy was reviewed against the `ux-copy` skill (clear, concise, consistent, useful, human; CTA, error, empty state, confirmation, loading and onboarding patterns). Landing page copy at `site/index.html` was reviewed against the `copywriting` skill (clarity, benefits, specificity, customer language, page structure, CTA formula, headline scoring). Both skills now live in `.claude/skills/`. The Curb (`site/curb/`) is editorial and was not audited.

Line numbers are from the working tree on `beta-reminders` as of this audit.

## Summary

The app's copy is mostly good. It is short, plain, and written for someone holding a phone on the street. The location ask, install gate, reminder fallbacks and offline search messages already follow the ux-copy patterns. The problems are in a few places:

1. Two screens send people to settings that don't exist.
2. Raw exception text reaches users.
3. The no-results screen names a control by the wrong label and gives no way to act on it.
4. Several things go by two or three names: reminders and alerts, until and till, "I moved it" and "I moved the car".

The landing page has strong material: a real city statistic, the 6.1 vs 2.8 day comparison, true-to-product notification mockups, and sources. Most of the weaker copy sits between those. The page has no meta description. The H1 scores 30/100 and doesn't say what Dodger does. Three section headings use filler ("takes the guesswork out", "peace of mind", "great parking spot"). The page has no social proof, and every CTA says "Try Dodger".

## Product copy (ux-copy)

### Fix first

**1. "Change in Settings" points to a setting that doesn't exist.**
`src/ui/DriveGuide.tsx:306`. A left-side curb box reads "Right side only / Change in Settings". There is no right-side option anywhere, and the gear button only re-runs onboarding (`Home.tsx:586`).
- Recommended: "Right side only / Left curb is across traffic". Until a setting exists, explain the reason instead of pointing at a fix.

**2. Raw errors are shown to users.**
`src/ui/Home.tsx:331` and `:402` call `setError(String(e))`, so any thrown error appears as "Error: …" in an alert callout. That breaks the what happened + why + how to fix pattern, and a network or worker failure would show developer text.
- Recommended: map known errors to copy and use a fallback for everything else. Fallback: "Couldn't plan a route. Check your signal and try again." Keep the planner's own messages ("Set a home pin first") without the "Error:" prefix.

**3. The no-results screen names the wrong control and offers no way to use it.**
`src/ui/DriveGuide.tsx:62–64`: "No legal spots found / Try “Also search farther blocks”, or a shorter stay. / [Back]". The toggle is labeled "Search farther blocks" (`Home.tsx:673`) and sits in a different panel, so the user has to find it alone.
- Recommended heading: "No legal spots on this route"
- Recommended body: "Every curb in your walk is too short, too soon, or ruled out."
- Recommended buttons: [Search farther blocks] [Shorter stay] [Back]

**4. The auto-park prompt uses Yes/No buttons.**
`src/ui/Home.tsx:563–572`: "Parked here? [No] [Yes]". The skill says to label buttons with the action.
- Recommended: "Parked here? [Not parked] [Save spot]"

**5. The FAQ sends snow days to settings, but the control is on the parked card.**
Landing FAQ: "When the city calls a snow suspension, add the date in settings." The real path is "It's suspended. Update my spot" on the parked card (`ParkedCard.tsx:170`), and it appears only within 14 hours of a cleaning deadline. This is covered with the landing fixes below, but it is a product truth problem.

**6. Snooze on the 10-minute reminder fires at the deadline.**
`public/push-sw.js:24` adds "Snooze 10 min" to every Android reminder, including "10 minutes left". Snoozing that one re-sends it at the ticket time.
- Recommended: on the `now` reminder, drop snooze or relabel it "Remind me in 5 min" and schedule it that way. This one needs a code change, not only copy.

**7. The first question asks where you live.**
Found by Matt after the audit, and fixed. `Onboarding.tsx:129` opened the first run with "Where do you live?". That asks for sensitive data before Dodger has explained anything. The step now reads "Where do you park most nights?", leads with cross streets ("Cross streets, like 7th Ave & Union"), says why Dodger needs it, and says it's saved only on this phone. "Saved only" is the accurate claim: typed searches go to NYC GeoSearch and Photon, so "never leaves your phone" would be false.

### Terminology

Use one term for each thing. Proposed glossary:

| Concept | Use | Replace |
|---|---|---|
| Notifications about moving | Reminders | "Alerts" panel title (`AlertsPanel.tsx:34`) |
| Leaving a spot | I moved the car | "I moved it" (`push-sw.js:23`, comment in `ParkedCard.tsx:43`) |
| Legal through a time | Until | "Till" (`DriveGuide.tsx:299,316`), "good till" (`DriveGuide.tsx:285`) |
| Starting a drive | Find a spot | "New route" (`FindSpot.tsx:239`), next to "Route options" and "More options" |
| How long a curb stays legal | Good for 5d 11h | "runway 5d 11h" (`Home.tsx:751`) |
| One side of one block | Curb | Mix of block, block side and curb in drive and landing copy. Keep "block" for the street between two corners |

### Clarity and jargon

| Where | Current | Recommended | Why |
|---|---|---|---|
| `Home.tsx:751` | Next ticket **Tue 9:00 AM** · runway 5d 11h | Next ticket **Tue 9:00 AM** · good for 5d 11h | "Runway" is engine vocabulary |
| `Home.tsx:642` | Not offered | Dodger skips this curb | Says who decided, and that it was a decision |
| `Home.tsx:130` | No saved route for this car yet. | No route saved for this spot. Tap Find a spot to plan one. | The empty-state pattern needs the next step |
| `StatsSheet.tsx:66` | MVP blocks | Your best blocks | Sports slang that isn't explained |
| `ParkedCard.tsx:178`, `Home.tsx:107` | See your lap | Replay your drive | "Lap" means nothing until you have seen one |
| `ReminderChannels.tsx:174` | Backup | Calendar backup | The label has no noun |
| `AlertsPanel.tsx:49` | Reminders (for every spot) | Reminders for every spot | Drop the parentheses |
| `AlertsPanel.tsx:44` | From this spot | For this spot | Matches the line below |
| `Onboarding.tsx:214` | Suggested: 4th Ave and Flatbush never, Prospect Park West always | Suggested: never 4th Ave or Flatbush, always Prospect Park West | Puts the verb first so it scans |
| `ParkedCard.tsx:60` | This keeps your Zero-Ticket Streak honest. | Keeps your zero-ticket streak accurate. | Brand capitals on a feature name; "honest" implies the user might lie |

### Already working (keep as models)

- Location ask (`LocationAsk.tsx`): each title is a user benefit, there is a privacy line ("Only used while Dodger is open. It isn't stored on our servers."), and the denied state gives OS-specific steps.
- Install gate (`InstallGate.tsx:78–86`): "So we can remind you to move your car" says why before asking. "Do this first: anything you set up here in Safari won't carry over" states the consequence.
- Search failures (`PlaceSearch.tsx:119,123`): say what failed, why, and what works instead, with an example.
- Reminder failure (`ReminderChannels.tsx:159`): "Our reminder server didn't answer. Use your calendar for this spot."
- Stats empty state (`StatsSheet.tsx:29`): explains what the screen is, why it's empty, and how to start.
- Ticket question (`ParkedCard.tsx:59–63`): the buttons are outcomes ("Yes, ticketed", "No ticket").
- Notifications (`src/engine/reminders.ts`): specific street, time and fine, and every one ends with an action.

### Smaller items

- `ParkFlow.tsx:66` "Save this spot" and `:122` "Save spot": use "Save spot" in both.
- `DriveGuide.tsx:72` "All stops, in driving order": fine. `:136` "Route options" and `Home.tsx:437` "More options" open the same panel, so use one label.
- `RouteReveal.tsx:522` "Sweeping your walk" is a pun in a loading step. It's charming, but the other steps are literal, so "Checking curbs in your walk" is clearer.
- `format.ts:20` "no ticket for 45+ days" vs `ParkedCard.tsx:135` "None in 45 days" vs countdown "45+ days": use "No sweeping in the next 45 days" wherever there's room.
- The countdown "Move in" uses class `eyebrow` (`ParkedCard.tsx:113`). It's a label above a number, not a heading kicker, so it doesn't violate the no-eyebrow rule. Check that it isn't styled as small uppercase mono.

## Landing page (copywriting)

### Headline scores

Scored with the skill's `headline_scorer.py` (0–100). The scorer rewards power words and numbers and penalizes length. It can't judge truth or voice, so the scores are a check, not the decision. The skill says never to present a headline under 60 as the primary recommendation.

| Headline | Score |
|---|---|
| Dodge the broom (current H1, rotating) | 23 |
| Dodge the street sweeper, the ticket, the DSNY sticker and the tow. (screen-reader H1) | 30 |
| Dodger takes the guesswork out of the week. | 30 |
| Peace of mind is one route away. | 30 |
| Generate a route, follow along as you drive, and find a great parking spot. | 26 |

### Fix first

**1. No meta description, and the title is only "Dodger".** The confidence on this one is strong. Link previews in iMessage, Instagram and Google show nothing useful, and that hurts the Feed Me pitch and word of mouth most.
- Title: "Dodger: alternate side parking for Park Slope"
- Meta description: "Find the Park Slope curb that stays legal longest, follow one route to it, and get reminded before the sweeper. About 6 days per park instead of 3."
- Add `og:title`, `og:description` and `og:image` (the route-map screenshot).

**2. The H1 doesn't say what Dodger does.** Test this one. "Dodge the broom" is memorable and fits the name. The value sits in the lead ("Park once, good for about 6 days") at body size. Two options:
- A, keep the rotating line and promote the lead to a subhead that reads as the headline: "Park once. Stay legal about 6 days." The scorer can't see the H1 and subhead together, so this is a judgment call.
- B, swap them. H1: "Park once and stay legal 6 days, without circling the block" (66). Subhead: the rotating "Dodge the broom" line.
- Other candidates over 60: "Save 2 moves a week: park where it stays legal 6 days" (66). "Find the Park Slope spot that stays legal 6 days, fast" (66).
- Every candidate says "6 days". The data is 6.1 days on average for the best curb within a five-minute walk. Keep "about" wherever the sentence isn't followed by that source line.

**3. The hero lock screen promises something the product doesn't send.** Strong confidence. The mock's first notification says "Your route will be ready at 8:15." The real night-before body (`reminders.ts:43`) is "{street} gets swept {range}." Either add that line to the real reminder or remove it from the mock. The How it works mockups already match the app.

**4. Filler headings.** Strong confidence. Each one should advance one argument.

| Section | Current | Recommended |
|---|---|---|
| Tickets | Dodger takes the guesswork out of the week. | Most drivers move 3 times a week. You could move once. |
| 3D drive | Generate a route, follow along as you drive, and find a great parking spot. | See which curb is legal before you reach it. |
| Smart routing lead | Every block is scored personally for you. Dodger builds the optimal route to help you quickly find a great parking spot. | Dodger scores every curb on your walk home and how long it stays legal, then drives you past the best ones first. |
| Final CTA | Peace of mind is one route away. | Park once this week. |

The tickets heading uses the page's own 3 vs 1 tally. Check that "most drivers" holds before shipping it; otherwise say "A typical week is 3 moves."

**5. Every CTA is "Try Dodger".** Test these. The skill's formula is action verb + what they get. The visitor's hesitation is "do I have to install something?", so the CTA can answer it.
- Hero: "Find my spot" (secondary: "See how it works")
- Final band: "Plan my first route"
- Nav: keep "Try Dodger" for space.
- Don't use "No signup" or "No account" here, since accounts are coming.

**6. No social proof.** Needs proof. The page has data credibility (city sources, sign counts) but nothing from a person who used it. In order of what's available soon:
- One or two beta-tester quotes with a first name and street ("— Dana, 6th Ave"), with their permission.
- A running count from the app, once there is one ("1,240 moves planned in Park Slope").
- Don't fabricate either one. Leave the slot empty until it's real.

### Structure and smaller items

- Nav: "Smart routing" is a buzzword label. Use "Route" or "How it picks". Nav says "Blog" and the footer says "The Curb", so use "The Curb" in both.
- How it works, step 1: "Choose where to park near" is awkward. Use "Pick where you're headed". The body ("Home by default, or tap anywhere on the map…") is good.
- Step 3 body: "Dodger pings you the night before the sweep, and again when it's time to move. No alarms to set." Drop the fragment: "Dodger reminds you the night before the sweep and again when it's time to move, so you don't set alarms."
- Data section: "Public data, straight from the city. Every sign, hydrant and sweep on your block." Good as is.
- Waitlist: good. "Notify me" fits the formula well enough for a form button.
- Footer line "Alternate side parking, handled." is fine as a sign-off.

### FAQ

- Add "What does it cost?" Visitors will ask, and the page doesn't say.
- Add "What do you store about me?" The app's real answer is strong (state stays on the phone, and location isn't stored on servers). Write it so it stays true once accounts arrive.
- Add "Which neighborhoods?" with a link to the waitlist.
- "Do I need to download anything?" starts with the fragment "No app store." Recommended: "No. Dodger runs in your phone's browser, so there's nothing to download from an app store. To get reminders on iPhone, …"
- Snow suspensions: replace "add the date in settings" with "the morning of a sweep, tap It's suspended on your parked spot and the countdown moves to the next sweep."

### Where the skill and house style disagree

The copywriting skill recommends rhetorical questions, analogies and puns. Dodger's voice rules (`.claude/product-marketing-context.md`) rule out rhetorical questions and forced metaphors, and those rules win (CLAUDE.md says so). The current page already follows the house style. Two section headings are questions ("Not in Park Slope?", "What matters to you?"). Both are labels for a choice the reader makes, so they can stay.
