# Design system

Dodger's app is built from a small set of tokens and components. Use them instead of writing new CSS for a screen. If a screen needs something they don't cover, add it here as a shared piece; don't add a one-off.

## Rules

- No raw values in components or screen CSS. Colors, type sizes, weights, spacing, radii, shadows and timings come from `src/ui/tokens.css`.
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
| Elevation | `--shadow-1`, `--shadow-2`, `--shadow-sheet`, `--shadow-marker` | Markers, toasts, sheets over the map |
| Motion | `--dur-fast`, `--dur-base`, `--dur-slow`, `--ease-out`, `--ease-spring`, `--press-scale` | Presses, sheets, switches |
| Touch | `--tap` 48, `--tap-lg` 56, `--icon-sm`, `--icon-md` | Button heights, icon sizes |

Map, canvas and 3D code can't read CSS variables. `src/ui/colors.ts` repeats the colors they share (`BRAND`, `INK`, `ZONE_COLOR`, `SCORE_COLOR`), with `alpha()` for transparency, and `tests/colorSystem.test.ts` fails if the two drift apart or a pair loses contrast.

## Components

| Component | File | When to use |
|---|---|---|
| `Button` | `Button.tsx` | Every button. `variant`: `primary` (the one thing to do; `tone="signal"` yellow, `tone="danger"` red), `secondary` (a second real choice), `quiet` (Not now, Cancel, Moved the car; `tone="danger"` for Turn off reminders), `link` (inside a sentence only), `icon` (one icon, needs `aria-label`). `size="lg"` for a screen's main action. |
| `ScreenHeader` | `ScreenHeader.tsx` | The top of a panel or sheet. `onBack` for a panel you went into from a list (chevron, left). `onClose` for a sheet over what you were doing (Done, right). |
| `BackButton` | `ScreenHeader.tsx` | Back above a full-screen step's headline (onboarding, install). `onMap` over the map. |
| `List`, `ListRow`, `SwitchRow` | `List.tsx` | Grouped rows on one card: settings, account actions, reminder switches. `ListRow` opens something (chevron) or runs an action (its icon; `tone="danger"` to destroy data). |
| `OptionRow` | `List.tsx` | Two or three big choices on a page, each its own card: Use my location, Pick it on the map. |
| `AskScreen` | `Ask.tsx` | A full-screen ask: install, reminders after Save spot, sign-in, the account wall. Map art and icon on top, words and buttons at the bottom; `lead` for what just happened (`SpotSaved`), `onSubmit` for a form. |
| `AskDialog` | `Ask.tsx` | The same ask as a card over the screen: location, This looks wrong, Send feedback. |
| `Callout` | `Callout.tsx` | A tinted box for something worth stopping on (`info`, `good`, `warn`, `alert`), with an optional `action` button. |
| `ScoreBadge` | `ScoreBadge.tsx` | A block's score: the number on a pill in its band's color, on Home and in the drive (`size="lg"`). Read, never tapped. |
| `Sheet` | `Sheet.tsx` | A bottom sheet over the map. Draggable sheets get the handle; `fixed` ones don't. |

Shared CSS classes without a component: `.segmented` (two or three options in one control, one picked), `.choice` (a picked card with a line under it: route goals, report reasons), `.chips`/`.day` (a scrolling row of options), `.field` (a labeled input), `.stack` (answers stacked full width), `.install-more` (a `<details>` disclosure with a chevron), `.hint` (secondary text).

## Formats

- Durations: `fmtDuration` in `src/ui/format.ts`, the glossary's "5d 11h": "40 min", "5h", "2d 6h", "6d", "45+ days". `fmtStay` rounds down for a running clock.
- A block's move time in a sheet: `MoveFacts` in `Home.tsx` (Good for, Good until), in the parked card's words.
- Move times: `fmtMoveTime` ("Thu 11:30 AM" within a week, "Dec 28, 11:30 AM" after).

## Kept as raw values, and why

- The standalone 3D drive page's controls (`.d3-btn`, `drive3d.html` on the dev server), a development tool that isn’t built for production.
- 3D scene and Victory Lap art (`src/drive3d/*`, `lapScene.ts`, `lapVideo.ts`): sky, brick, tree and holiday palettes are illustration, not UI.
- Map-only colors with no UI twin: `PICKABLE` in `Onboarding.tsx` (unpicked blocks), `MINOR_LABEL` in `streetLabels.ts`, the score line's `hsl()` steps in `RouteReveal.tsx`.
- `z-index` stays numeric, and component sizes that are geometry rather than style (map heights, the spot map's 136 px) stay in px.
- Matt's Note tool (`NoteTool.tsx`, `noteTool.ts`): on his phone only.
