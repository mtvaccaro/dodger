# Design system

Dodger's app is built from a small set of tokens and components. Use them instead of writing new CSS for a screen. If a screen needs something they don't cover, add it here as a shared piece; don't add a one-off.

## Rules

- No raw values in components or screen CSS. Colors, type sizes, weights, spacing, radii, shadows and timings come from `src/ui/tokens.css`. `npm run lint` (`scripts/review/design-lint.mjs`) fails on raw colors, weights and radii, on a `font-size` that isn't a `var(--text-*)` alone (no em, vw, `min()` or `calc()`), on a `font:` shorthand with raw values, on an elevation `box-shadow` that isn't a `--shadow-*` (inset lines and rings are outlines and pass), and on raw durations, `cubic-bezier()`s and the `ease-in`/`ease-out` keywords, in `src/index.css`, `src/drive3d/drive3d.css` and `src/ui/`. A line that must keep one says why with `ds-allow: <reason>`.
- One white button per screen: the thing to do. Yellow means the car, the route, or the one action that can't wait (Find a spot once the move is due). Never yellow text on a light ground.
- Every tap target is at least 48 px tall (`--tap`); while driving, 56 px (`--tap-lg`, `size="lg"`).
- No eyebrow labels: no small uppercase text above a heading or card.
- No top-edge highlights: no top border or inset 1 px line on a card or sheet.
- No floating controls: every control sits in the card, sheet or header it acts on. The map's own controls (recenter) and the back chevron over the map on Where's home? are the exceptions.
- Never the word "curb" in copy. Copy goes through the `ux-copy` skill.

## Tokens (`src/ui/tokens.css`)

| Group | Tokens | Use |
|---|---|---|
| Grounds | `--bg`, `--surface`, `--surface-2`, `--surface-3`, `--line`, `--line-2` | Page, sheet, card, raised card; hairlines between rows |
| Text | `--text`, `--text-2`, `--text-3` | Body, secondary, tertiary. All pass 4.5:1 on every surface |
| Roles | `--go`/`--go-ink`, `--signal`/`--signal-ink`, `--selected`, `--link`, `--danger`, `--warning` | Primary button, the signal, a picked option, links, destructive, warnings |
| Parking states | `--green`, `--red`, `--purple`, `--warning`; text steps `--legal-text`, `--sweep-text`, `--warning-text`, `--metered-text`; grounds `--legal-tint`, `--warning-tint`, `--danger-tint` | Legal, sweep, metered, due. Use the text step for words, the tint for a card's ground |
| Type | `--text-xs` 12 to `--text-display-lg` 52; `--weight-body`, `--weight-strong`, `--weight-headline` | 12 px is the floor, including map labels |
| Space | `--space-0-5` 2 to `--space-12` 48; `--page-x` | Gaps and padding |
| Radius | `--radius-xs` 4, `--radius-sm` 10, `--radius-md` 16, `--radius-lg` 24, `--radius-pill` | Fields and small tiles `sm`; cards `md`; sheets `lg`; buttons `pill` |
| Elevation | `--shadow-1`, `--shadow-2`, `--shadow-sheet`, `--shadow-float`, `--shadow-dialog`, `--shadow-marker` | Markers, toasts, sheets over the map, cards over the 3D drive, asks |
| Motion | `--dur-fast`, `--dur-base`, `--dur-slow`, `--dur-spin`, `--dur-pulse`, `--stagger`; `--ease-out` (arriving), `--ease-in` (leaving), `--ease-spring` (the Victory Lap); `--press-scale` | Presses, sheets, switches, spinners. Items that arrive in turn wait `calc(var(--stagger) * n)` |
| Touch | `--tap` 48, `--tap-lg` 56, `--icon-sm` 18, `--icon-md` 22 | Button heights; an icon beside text is `--icon-sm`, a standalone one `--icon-md` |

Map, canvas and 3D code can't read CSS variables. `src/ui/colors.ts` repeats the colors they share (`BRAND`, `INK`, `ZONE_COLOR`, `SCORE_COLOR`), with `alpha()` for transparency, and `tests/colorSystem.test.ts` fails if the two drift apart or a pair loses contrast.

## Components

| Component | File | When to use |
|---|---|---|
| `Button` | `Button.tsx` | Every button. `variant`: `primary` (the one thing to do; `tone="signal"` yellow, `tone="danger"` red), `secondary` (a second real choice), `quiet` (Not now, Cancel, Moved the car; `tone="danger"` for Turn off reminders), `link` (inside a sentence only), `icon` (one icon, no fill, needs `aria-label`), `square` (one icon on secondary's fill beside other buttons in a row: Replay, the drive's view switches; `aria-pressed` shows it on). `size="lg"` for a screen's main action. Cancel is always `quiet`, under the primary, as in the asks (Save spot, Head to your car). |
| `ScreenHeader` | `ScreenHeader.tsx` | The top of a panel or sheet. `onBack` for a panel you went into from a list (chevron, left). `onClose` for a sheet over what you were doing (Done, right); `closeLabel="Cancel"` only when closing drops something under way (the route review drops the route). |
| `BackButton` | `ScreenHeader.tsx` | Back above a full-screen step's headline (onboarding, install). `onMap` over the map. |
| `List`, `ListRow`, `SwitchRow` | `List.tsx` | Grouped rows on one card: settings, account actions, reminder switches. `ListRow` opens something (chevron) or runs an action (its icon; `tone="danger"` to destroy data). |
| `OptionRow` | `List.tsx` | Two or three big choices on a page, each its own card: Use my location, Pick it on the map. |
| `AskScreen` | `Ask.tsx` | A full-screen ask: install, reminders after Save spot, sign-in, the account wall. Map art and icon on top, words and buttons at the bottom; `lead` for what just happened (`SpotSaved`), `onSubmit` for a form. |
| `AskDialog` | `Ask.tsx` | The same ask as a card over the screen: location, This looks wrong, Send feedback. |
| `Callout` | `Callout.tsx` | A tinted box for something worth stopping on (`info`, `good`, `warn`, `alert`), with an optional `action`: its one button (Try again), under the text rather than a link in the sentence. |
| `ScoreBadge` | `ScoreBadge.tsx` | A block's score: the number on a pill in its band's color, on Home and in the drive (`size="lg"`). Read, never tapped. |
| `Sheet` | `Sheet.tsx` | A bottom sheet over the map. Draggable sheets get the handle; `fixed` ones don't. |

Shared CSS classes without a component: `.segmented` (two or three options in one control, one picked), `.choice` (a picked card with a line under it: route goals, report reasons), `.chips`/`.day` (a scrolling row of options: Good until, the route review's changes, each a `Button` with `className="day"` there), `.field` (a labeled input), `.stack` (answers stacked full width), `.install-more` (a `<details>` disclosure with a chevron), `.hint` (secondary text).

## Formats

- Durations: `fmtDuration` in `src/ui/format.ts`, the glossary's "5d 11h": "40 min", "5h", "2d 6h", "6d", "45+ days". `fmtStay` rounds down for a running clock.
- A block's move time in a sheet: `MoveFacts` in `Home.tsx` (Good for, Good until), in the parked card's words.
- Move times: one format everywhere, "Thu 11:30 AM" within a week and "Dec 28, 11:30 AM" after. `fmtMoveTime` for a label or a value ("45+ days" for none), `fmtWhen` inside a sentence ("not in the next 45 days" for none), `fmtMoveTimeParts` for the parked card's big time, `fmtWhenShort` ("Jan 7", no time) only where a phone line can't fit the time: the drive's side cards and the Victory Lap.
- Time ranges drop ":00", like a sign's hours (`fmtClock`): `fmtBestWindow` gives "Sun 1–3 PM" for the best time to move.
- Trip days: `fmtTripDay` ("Sat, Jan 2") for a day picked on the trip screen, `fmtTripEnd` for the same day from a trip's end time, `fmtTripDates` ("Dec 26 – Jan 2") for the trip on one line.

## Kept as raw values, and why

- The 3D drive's development tools: the standalone page's controls (`.d3-btn`, `drive3d.html` on the dev server), the tuning panel (`.tune*`, `?tune`) and the debug readout (`.d3-debug`). None is built for production; the lint skips those rules in `drive3d.css` and checks the rest.
- 3D scene and Victory Lap art (`src/drive3d/*`, `lapScene.ts`, `lapVideo.ts`): sky, brick, tree and holiday palettes are illustration, not UI.
- Map-only colors with no UI twin: `PICKABLE` in `Onboarding.tsx` (unpicked blocks), `MINOR_LABEL` in `streetLabels.ts`, the score line's `hsl()` steps in `RouteReveal.tsx`.
- `prefers-reduced-motion` turns animations to `0.01s` (all but instant) rather than a token.
- `z-index` stays numeric, and component sizes that are geometry rather than style (map heights, the spot map's 136 px) stay in px.
- Matt's Note tool (`NoteTool.tsx`, `noteTool.ts`): on his phone only.
