# Color system spike

Status: Matt chose direction A on 2026-12-20. Steps 1 to 4 shipped in PR #31. The rest (the 3D drive overlay, The Curb, help and privacy pages, the tab bar pages and the first route build) follows on branch `claude/dodger-100-color-system-a2`, with the checks as `tests/colorSystem.test.ts`. Style tiles for all three directions: `color-system/style-tiles.html`.

## Recommendation

Adopt direction A, "Signal on slate": slate night grounds, a periwinkle secondary (the color-wheel complement of Dodger yellow) for links, selection and alternating site sections, and yellow kept for the mark, the car, the route and one call to action per screen. Ship it on the landing page first (about 1 day), then the app (about 2 days, most of it the map and chart colors).

Direction C, "Paper and ink", is the alternative if you want the landing page in daylight. Its app is the same as A's, so picking A now doesn't close off C for the site later.

## What's wrong today

Counted in the code on `beta-reminders` at b3f2ea1, and seen in screenshots at iPhone 13 size (`shots/*-before.jpg`).

- The landing page paints Dodger yellow in 38 rules: 10 yellow glows (`box-shadow`/`drop-shadow` with `rgba(255,214,10,…)`), a pulsing glow on every primary button (`btn-pulse`), 6 radial yellow washes behind the hero, phone and lock screens, every selected state (segmented control, mode cards, day pickers, ranks), the big stat numbers, step bullets, the FAQ "+" and the "Now in Brooklyn" line. With yellow on everything, nothing reads as the thing to look at, and the glows read as busy rather than polished.
- The page has no second color. The only hues besides yellow are data colors (green, orange, red) and they're tied to meaning, so there is nothing to carry links, selection or a change of section without borrowing yellow.
- The app uses brand yellow for two unrelated jobs: the brand signal (car, route, "look here", 43 uses of `--signal`) and the middle of three data scales (score band 7, the 5 to 9 minute walk zone, "2 days" in the route explainer, the "due" stage of the parked card). The same yellow means "your car" and "medium".
- Contrast: secondary text `#9b9b9b` on black passes WCAG (7.6:1) but scores APCA Lc 48, under the Lc 60 that small content text needs; tertiary `#666` scores Lc 23 and is used for 13px labels ("Next suspension"). Metered purple `#b933ad` is 3.6:1 (fails as text).
- Color blindness: legal green `#32ae71` and sweep red `#e97762` are ΔE 5.6 apart under deuteranopia, below the floor of 6. The dash on sweep blocks is what keeps the map readable; the route explainer's labels ("6 days" / "8 hours") rely on color alone.

## How the system was built

Skills used, and what each changed:

- `dataviz`: the method for every colored thing on the map and in charts. It moved the duration and score colors from a green/yellow/red traffic light (categorical) to a one-hue ramp (ordinal), since "good for 2 days" and "good for 6 days" differ in amount, not kind. Its validator (`validate_palette.js`) confirmed today's legal/sweep pair fails CVD separation (ΔE 5.6) and direction A's passes (8.1); the duration ramp passes the ordinal checks (monotone lightness, ΔL ≥ 0.06, single hue).
- `design:design-system`: the three layers (primitives, semantic roles, components) and the rule that components only use semantic tokens. It set the naming in the token tables below and the migration order.
- `design:accessibility-review`: WCAG 2.1 AA targets for every pair (4.5:1 text, 3:1 large text, UI and focus).
- `design:design-critique`: the first-impression read of today's hero (the eye goes to the glowing white button and the yellow "Now in Brooklyn" before the headline) and the before/after comparisons.
- `frontend-design:frontend-design`: the brief to make one element the memorable thing and keep the rest quiet, and its list of generated-design defaults. That list ruled out a cream background with a terracotta accent and acid-on-black, and it's why direction C uses a cool white page, not the brand brief's `--sidewalk` cream `#f4f1ea`.
- `SearchSkills` for color, palette, brand and token skills returned nothing to add.

Method:

1. Primitives are OKLCH ramps on one shared lightness scale (`scripts/spike/color-system.mjs`). Step 500 of every ramp has OKLCH L 0.67, so a green-500 and a red-500 look equally light and swapping hue never changes emphasis. Chroma peaks where each hue can hold it and is cut to stay inside sRGB. Neutrals get three extra deep steps (960, 975, 990) for dark grounds.
2. Dodger yellow `#FFD60A` is OKLCH L 0.885, C 0.181, h 94.8. It sits exactly on yellow-200 and the yellow ramp is built around it.
3. Secondaries are chosen by color relationship, then by subject. A's periwinkle is hue 275, yellow's hue plus 180: complementary colors make each other look more saturated, so a small amount of yellow on periwinkle and slate reads strongly without glow. B's green is the hue of NYC street-name signs. C's ink blue is a deep blue for type and actions on white.
4. Semantic roles map onto today's variable names (table below), so components don't change in the first pass.
5. Every text and UI pair gets WCAG 2 and APCA scores; every map color pair gets OKLab ΔE under normal vision and simulated protanopia, deuteranopia and tritanopia (Machado 2009, the model the dataviz thresholds are calibrated to). The full tables are in `color-system/checks.md`, regenerated by the script.

## Rules for every direction

Yellow (`signal`) does one job: it marks the thing to look at next. On a screen that is the car, the route, the mark, and on the landing page the one main call to action in view.

- No yellow glows, washes, pulses or gradients.
- No yellow text, except the wordmark tile (black "d" on yellow).
- No yellow for selected states; they use `selected`, the secondary.
- No yellow in data scales: scores, zones and durations use their own ramps.
- Proportion on the landing page: about 60% neutral ground, 30% secondary (section bands, selection, links), under 5% yellow. In the app, yellow only where the car or route is.

Parking colors are a code, not a mood, so they're the same in all three directions:

| Role | Map stroke | Text on dark | Rule |
|---|---|---|---|
| `legal` | green-400 `#50c88b` | green-300 `#7ce0a8` | solid line |
| `sweep` | red-500 `#ec6359` | red-300 `#ffb0a6` | always dashed: legal and sweep stay apart in shape, not only hue |
| `metered` | violet-400 `#c198f0` | violet-300 `#d7b6ff` | |
| `no-parking` | neutral-600 | text-tertiary | recessive gray, solid |
| `unknown` | neutral-500 | text-tertiary | dashed gray |
| `warning` | orange-400 `#eb9a00` | orange-300 `#ffb756` | UI only (callouts, "due"), always with an icon and words. The hue was found by search: it sits ΔE 15 from both yellow and sweep red |
| `duration-1…4` | green-800 → green-300 | use `legal-text` | ordinal: more time is brighter. Replaces the green/yellow/orange/red score and "days" colors |

Other rules:

- Text uses text tokens, never a data color. Labels like "6 days" use `legal-text`, not the line color.
- Map lines are drawn at OKLCH L 0.67 to 0.75, above the 0.48 to 0.70 band the dataviz skill sets for chart marks on dark. That's on purpose: map lines are thin and read outdoors. Contrast and CVD separation still pass.
- The sweep / no-parking pair is ΔE 7 under protanopia (needs a pattern); sweep is always dashed, which covers it.

## Direction A: Signal on slate (recommended)

Slate neutrals (hue 255, chroma 0.014) replace pure black and gray. They're cool, so yellow reads warmer and stronger against them. Periwinkle carries everything interactive that isn't the main action. On the landing page alternate sections sit on deep periwinkle-950 bands.

| Semantic token | Value | Today's variable (app / site) |
|---|---|---|
| `ground` | slate-990 `#080d12` | `--bg` / `--bg-base` |
| `surface-1` | slate-975 `#0f1319` | `--surface` / `--bg-surface`, `--bg-footer` |
| `surface-2` | slate-960 `#161b21` | `--surface-2` / `--bg-card` |
| `surface-3` | slate-950 `#20242b` | `--surface-3` |
| `border-subtle` | slate-900 `#31363d` | `--line` / `--border-subtle` |
| `border` | slate-800 `#484e55` | `--line-2` / `--border-medium` |
| `text-primary` | slate-50 `#f4f7fc` | `--text` / `--text-primary` |
| `text-secondary` | slate-300 `#c1c8d0` | `--text-2` / `--text-body`, `--text-muted` |
| `text-tertiary` | slate-400 `#a8afb7` | `--text-3` / `--text-tertiary` (large or non-essential text only) |
| `action` / `action-ink` | slate-50 / slate-990 | `--go` / `--go-ink` (app primary button stays light) |
| `signal` / `signal-ink` | `#FFD60A` / slate-990 | `--signal`, `--dodger-yellow` / `--y`; site CTA |
| `link`, `focus`, `selected`, `info` | periwinkle-300 `#b7c4ff` | `--link`, `--info` / `--accent`, `--accent-bright`, `--border-accent` |
| `selected-ink` | slate-990 | (new) |
| `selected-tint` | periwinkle-950 `#191d4f` | `--accent-subtle` (replaces yellow at 8%) |
| `band`, `band-card` | periwinkle-950, periwinkle-900 `#282d69` | (new, site) |
| `band-text`, `band-text-2` | periwinkle-50, periwinkle-200 | (new, site) |

Contrast (full table in `checks.md`): every text pair meets WCAG AA and its APCA target. Secondary text goes from Lc 48 to 73; tertiary from Lc 23 to 58. Legal / sweep under deuteranopia goes from ΔE 5.6 to 8.1.

Before and after: `shots/site-hero-a.jpg`, `shots/site-2-a.jpg`, `shots/app-home-a.jpg`, `shots/app-intro-a.jpg`, `shots/app-route-a.jpg`.

## Direction B: Asphalt and sign green

Warm graphite neutrals (hue 75) and a deep street-sign green as the secondary. Legal uses the same green family, so the brand color and the good outcome are one idea ("legal longer" is the product). The cost: green stops being free for "legal" as a pure signal, and a green brand band next to green legal lines on the map makes green carry two meanings. The graphite reads warmer and more like asphalt at night; next to yellow it's less crisp than slate.

Tokens: as A, with graphite in place of slate, sign green (`signgreen`) in place of periwinkle for link, selected and bands, `legal` = signgreen-400 and the duration ramp on signgreen. Focus rings use yellow-300 so they don't look like a legal color. All text pairs pass; sweep / no-parking is ΔE 5 under protanopia, so the dash is required (it's always there).

## Direction C: Paper and ink

The landing page moves to a cool white page (slate-50 `#f4f7fc`, cards white) with ink-blue type and actions (ink-950 `#011d5b` headings, ink-700 `#2c5fc4` buttons and links) and deep ink-950 bands for the dark sections that hold phone mockups. Yellow appears only as a solid fill (the mark, the car, the route), never as a line or text on white, where it measures 1.3:1. The app keeps A's slate night grounds.

This is the biggest change to the site's mood and the most "editorial" of the three. It also matches The Curb's light reading pages. The cost is effort: the landing page has hard-coded dark values (mockups, `#000` bullets, `#1f1f1f` rows) that need tokens before a light page looks finished. The screenshots show it with only the variables swapped.

## Migration plan

Site first: it's one file, it's what Matt flagged, and it doesn't touch the beta.

1. Site tokens (about 0.5 day). Replace the `:root` block in `site/index.html` with the semantic tokens for the chosen direction, add `--signal`, `--selected`, `--selected-tint`, `--band*`, and remap `--accent*` to `selected`/`focus`.
2. Site yellow cleanup (about 0.5 day). Remove the 10 glows, `btn-pulse`, the 6 yellow washes; point selected states, ranks, step bullets, stat numbers and the FAQ "+" at the new tokens; make the hero CTA the one yellow element (the nav button turns outline); add the bands to `.life`, `#data` and `#get`. The override in `color-system/direction-a.css` is a working starting point for this.
3. App tokens (about 0.5 day). Replace the grays in `src/index.css` `:root` with the slate tokens and add `--selected`, `--selected-tint`, `--warning`, the `*-text` tokens. Point toggles, side picks, view switch and report reasons at `--selected`; callouts, "Reminders off" and `move-hero.due` at `--warning`; ghost buttons at `--link`.
4. Map and data colors (about 1 day). `src/ui/colors.ts`: legal, sweep, metered, no-parking, unknown to the new values; `SCORE_COLOR` and `ZONE_COLOR` to the duration and secondary ramps (drop `BRAND.yellow` from both); `RouteIntro.tsx` "2 days" and `ParkedCard.tsx` "due" off yellow; label text to the `*-text` tokens. Check `MapView.tsx` route and pulse colors (`#ffd60a`, `rgba(252,204,10,…)`, an older MTA yellow) and `lapScene.ts`.
5. 3D drive (about 0.5 day). `src/drive3d/drive.ts` and `drive3d.css` read `BRAND` and `--signal`; the yellow route stays, side colors follow `colors.ts`. Re-render `site/media/drive-dusk.mp4` only if the side colors change visibly.
6. Checks (ongoing). Move `scripts/spike/color-system.mjs` checks into a Vitest test over the shipped tokens so a later color edit that breaks contrast or CVD separation fails `npm test`.

Total: about 1 day for the site, 2 to 2.5 days for the app. Direction C adds about 1.5 days on the site for the hard-coded dark values.

## Files

- `scripts/spike/color-system.mjs`: ramps, directions, checks; writes everything in `docs/spikes/color-system/`.
- `scripts/spike/color-shots.mjs`: iPhone 13 screenshots of the site (served from `site/`) and the app (dev server), with a direction's CSS injected and its map colors swapped in the dev server's modules. `node scripts/spike/color-shots.mjs <outDir> http://localhost:5173`.
- `docs/spikes/color-system/checks.md`: every contrast and CVD table, for today and each direction.
- `docs/spikes/color-system/tokens-{a,b,c}.json`, `primitives.json`: the values.
- `docs/spikes/color-system/direction-{a,b,c}.css`, `colors-{a,b,c}.json`: the screenshot overrides.
- `docs/spikes/color-system/shots/`: before and after at iPhone size.
