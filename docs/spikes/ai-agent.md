# Dodger AI agent spike: models, cost, build plan

Researched 2026-12-20. Prices from platform.claude.com/docs/en/about-claude/pricing and /docs/en/models/haiku-5-5/overview, read that day; everything marked "estimate" is not from a doc.

## Summary

- **The model only has to translate a sentence into a request.** "Spot near my house good until at least Thursday afternoon" becomes a `PlanInput` the app already accepts (`mode`, `target`, `near`, `metered` in `src/ui/planner.ts`). The on-device planner (`plan()` → `planRoute`) does all the parking reasoning. The model fills in the request, then explains the planner's answer.
- **Recommended model: Claude Haiku 5.5** (`claude-haiku-5-5`). Filling in a request and writing a one-line reply is what Haiku is built for. Sonnet 5.5 costs about 18x more per chat and buys little here.
- **Cost: almost nothing on Haiku.** About $0.0008 per chat with prompt caching. At 100k monthly users and 30 chats each, about $2,400 a month ($0.024 per user). Sonnet 5.5 would be about $43,500 a month at the same level.
- **A paid tier isn't needed to cover model cost.** On Haiku a $3–5 tier keeps more than 99% of the price after tokens. Payment fees, Vercel Pro and accounts cost more than the model.

## 1. Architecture

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. One call, no tool loop (prototype)** | Phone sends the text and a small context block to `api/agent.js`. One Claude call with structured output returns a `FindRequest`-shaped JSON. The phone runs `plan()` and shows the normal route view with a templated line. | Cheapest (one call). Simple. The model never states a time itself. | Can't ask follow-up questions well. No free-form replies. |
| **B. Tool loop, tools run on the phone (recommended for v1)** | Phone → `api/agent.js` → Claude with tools. When Claude asks for a tool, the server passes it to the phone, the phone runs the engine and posts the result, and the server continues. | Engine stays on the phone, as CLAUDE.md requires. User settings and the dataset stay local. No precise location leaves the phone. Handles follow-ups ("anything closer?"). | About 2 round trips per question (estimate 2–4 s). Needs a small client loop. |
| C. Tool loop, engine on the server | Import `src/engine` into a Vercel function with `parkslope.json` (2.6 MB). | One round trip. | User zones and settings would have to be uploaded, breaking "all user state on device". Bigger cold starts. |
| D. Managed Agents | Anthropic hosts the loop. | No loop code. | Bills session runtime ($0.08/session-hour) and keeps history. Tools run on the phone anyway. Overkill. |

**Recommendation:** prototype with A, ship B, using the plain Messages API from a plain-JS Vercel function (`@anthropic-ai/sdk`, manual loop, since tool results come from the phone across requests).

**Voice:** the phone's own speech recognition (`webkitSpeechRecognition`, already used by the Note tool), $0. A speech-to-text API would cost about $0.006/min (estimate), more than the Haiku call itself; avoid unless the phone's recognizer fails.

**Privacy:** send street names, never coordinates: "Home" as a label, the car's block as "7th Ave, Union–President, east side", results as block names with legal-until times. The phone resolves "near Grand Army Plaza" with `geocode.ts` / `places.ts`.

### Tools the agent needs

| Tool | Backed by | Side effect |
|---|---|---|
| `find_spot(goal, until?, near, metered?)` | `plan()` in `src/ui/planner.ts` | No. Opens the route view. |
| `when_must_i_move()` | `nextTicketable` / `sweepOutlook` in `src/engine/runway.ts` | No |
| `check_block(block, at?)` | `nextTicketable`, `activeCleaningEnd` | No |
| `save_spot()` | `parkActions.ts` | Yes: proposed, the user taps to confirm. |
| `set_reminders()` | `ReminderAsk` / `push.ts` | Yes: through the in-product ask, never straight to the system prompt. |

Gaps: the Good until choice picks days only, but `PlanInput.target` takes a full `Date`, so "Thursday 3 pm" needs no engine change. "Afternoon" needs a fixed meaning (say 3 pm ET). Dates are safer resolved in code: the model outputs `{weekday: "thu", part: "afternoon"}` and code computes the time.

## 2. Model choice

| Model | Input / output per MTok | Cache write (5m) / read | Verdict |
|---|---|---|---|
| **Claude Haiku 5.5** | $0.10 / $0.50 | $0.125 / $0.01 | **Enough.** Built for classification, extraction and routing; fastest. Run at low effort. |
| Claude Sonnet 5.5 | $2 / $10 | $2.50 / $0.10 | Better with vague or multi-part requests. Keep as a fallback if Haiku fails the eval. |
| Claude Opus 5.5 | $4 / $20 | $5 / $0.20 | Not needed. |

Batch pricing (50% off) doesn't apply to live chat. Tool use adds 286 system-prompt tokens per call.

## 3. Tokens per chat (estimates)

| Piece | Tokens |
|---|---|
| System prompt (role, ASP basics, "only state times from tool results", style) | ~800 |
| 5 tool definitions | ~1,000 |
| Tool-use system prompt (doc) | 286 |
| **Fixed, cacheable prefix** | **~2,100** |
| Context (NY time and weekday, home label, car block, prefs) | ~150 |
| User turn | ~40 |
| Call 1 output (tool request) | ~200 |
| Tool result (top 3 blocks, legal-until, walk minutes) | ~300 |
| Call 2 output (one or two lines) | ~150 |

A typical chat is 2 questions = 4 calls: about **13,000 input** and **700 output** tokens. With caching, about 80% of input is cache reads.

| Cost per chat | No caching | With caching |
|---|---|---|
| Haiku 5.5 | $0.0017 | **$0.0008** |
| Sonnet 5.5 | $0.033 | $0.0145 |
| Opus 5.5 | $0.066 | $0.029 |
| Option A, one Haiku call | $0.00025 | ~$0.0001 |

## 4. Monthly model cost (with caching)

Monthly cost = monthly active users × chats per user × cost per chat.

**Haiku 5.5**

| Users | Light (3 chats) | Medium (10) | Heavy (30) |
|---|---|---|---|
| 100 | $0.24 | $0.80 | $2.40 |
| 1,000 | $2.40 | $8 | $24 |
| 10,000 | $24 | $80 | $240 |
| 100,000 | $240 | $800 | $2,400 |

**Sonnet 5.5**

| Users | Light (3) | Medium (10) | Heavy (30) |
|---|---|---|---|
| 100 | $4 | $15 | $44 |
| 1,000 | $44 | $145 | $435 |
| 10,000 | $435 | $1,450 | $4,350 |
| 100,000 | $4,350 | $14,500 | $43,500 |

Without caching, multiply Haiku by about 2.1 and Sonnet by about 2.3.

**Other costs (estimates, verify before approving):**
- Vercel: a paid tier is commercial use, so Pro (about $20/month per seat). At the top end, about 12M function calls a month; check Pro's included amounts.
- Anthropic API: no free tier; prepaid credits ($5 minimum). A new paid service, needs Matt's approval. The top end needs a higher rate-limit tier (about 5 requests/s average, more before morning sweeps).
- Upstash: per-user rate-limit counters, already in the stack.

## 5. Pricing

| | Haiku | Sonnet |
|---|---|---|
| Model cost per paying user, heavy use | $0.024/month | $0.44/month |
| Share of a $3/month price | ~1% | ~15% |
| Worst case at the caps below | ~$0.12 | ~$2.20 |

- Card fees on $3 (about $0.39, estimate) cost more than Haiku.
- Haiku is cheap enough for a free taste, say 5 questions a month (about $200/month at 100k users).
- Limits: about 20 questions a day and 300 a month per user, about 6 calls per chat, `max_tokens` about 1,000, conversations capped at 10 turns, off-topic requests refused.
- Limits need an identity (an account or a signed device token); without one, anyone can run up the bill.

## 6. Risks and open questions

- **Wrong dates** ("Thursday" said on a Thursday, "afternoon", "this weekend"): resolve dates in code and show an editable "Legal until Thu 3:00 PM" before planning.
- **The model stating parking rules from its own knowledge:** the system prompt forbids it; only tool results may state times. Option A avoids it entirely.
- **Speech recognition in an iPhone Home Screen app** may be unreliable; check the Note tool's mic there first.
- **Latency:** two calls per question plus phone round trips; stream the final reply.
- **Accounts and payments** are prerequisites for a paid tier and for limits, and are bigger jobs than the agent.
- **Privacy:** the user's words go to Anthropic; the privacy note needs a line. Block names only.
- **Open:** voice while driving raises the bar for voice quality and safety.

## Build plan, smallest first

1. **Prototype, 1–2 days (option A):** `api/agent.js` with one Haiku call returning `{goal, untilWeekday?, untilPart?, untilDate?, near, placeText?, metered?}` behind a dev flag; a text box and mic on Find a spot; code resolves dates and places, calls `plan()` and opens the route view; log token use; an eval of 50–100 real phrasings scored on the resulting `PlanInput`.
2. **v1 (option B):** tool loop with `find_spot`, `when_must_i_move`, `check_block`; prompt caching; rate limits; replies grounded in tool results.
3. **v1.1:** `save_spot` and `set_reminders` as actions the user confirms.
4. **Paid tier:** accounts, payments, quotas, a monthly spend alert.
