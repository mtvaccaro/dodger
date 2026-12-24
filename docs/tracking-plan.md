# Tracking plan

The app sends events from `src/ui/analytics.ts` through the Mixpanel SDK (`mixpanel-browser`, loaded in its own chunk), and puts no coordinates, addresses or contact details in event properties. If the SDK can't load, events go straight to the ingestion API. Push deliveries come from `public/push-sw.js`. The landing page and The Curb (`site/index.html`, `site/curb/`) load `site/mp.js`, which runs the Mixpanel JS SDK. All of them use the same anonymous device id (`dodger.deviceId` in localStorage) as `distinct_id`.

## Session replay and heatmaps

The app (`src/ui/analytics.ts`) and the landing page and The Curb (`site/mp.js`) record every session (`record_sessions_percent: 100`) and collect heatmap data from those replays (clicks, rage and dead clicks, scroll depth). Masking is the least the SDK allows: text, images, video and most inputs are visible. The SDK always masks email, tel, password and hidden inputs, so the FAQ question form's email field stays masked. The SDK keeps its state in localStorage, not cookies. In the app, the map is a WebGL canvas, which replay doesn't capture, so it shows blank; everything drawn in HTML (sheets, buttons, the drive drawer) is recorded except what sits under `.mp-mask`: the address search (so typed home addresses never reach Mixpanel) and the device id on the privacy note. The privacy page (`site/privacy/`) doesn't load Mixpanel. The privacy note (`src/ui/privacyText.ts`) describes all of this; update it when masking changes.

`VITE_MIXPANEL_TOKEN` turns it on: Vite builds it into the app, `scripts/site/stamp-token.mjs` stamps it into `dist/mp.js`, and `api/_lib/push.js` passes it to the service worker inside each push. Without it, the app logs events to the console in dev and nothing is sent.

## On every app event

`platform`, `browser`, `standalone`, plus the device's first touch, recorded once on the first visit to the landing page or the app: `first_landing_page` (`landing` or `app`), `first_referrer_domain`, `first_utm_source`, `first_utm_medium`, `first_utm_campaign`, `first_utm_content`, `first_utm_term`. Landing page events carry the same first-touch properties.

Identity: signed out, the distinct id is the device id. Signing in calls Mixpanel `identify` with the account's user id, keeping the device id as `$device_id`, so the device's earlier events join the user; signing out resets to the device id (`src/ui/analytics.ts`). Push deliveries are still sent with the device id, which joins through `$device_id`.

On iPhone, a Home Screen app has its own storage, so after install it gets a new device id and first touch. Signing in on both joins them under the user.

## Acquisition

| Event | When | Properties |
|---|---|---|
| `landing_page_viewed` | The landing page, a Curb page or the help page (`/help/`) loads | `page` (`landing`, `curb`, `sweep_clock`, `help`), `utm_*`, `referrer_domain`, `page_context` (URL hash), `from_in_app` (the `iab` URL parameter: `instagram`, `facebook`, `tiktok` or `other` when the visit came from an in-app browser via the Safari sheet, else null) |
| `try_dodger_clicked` | Any Try Dodger link on the landing page | `location` (`nav`, `top` for the hero, another section id, or `footer`), `utm_source` |
| `safari_prompt_shown` | The landing page's Open Dodger in Safari sheet opens in an in-app browser: on load, and on each Try Dodger tap | `app` (`instagram`, `facebook`, `tiktok`, `other`), `platform` (`ios`, `android`), `trigger` (`load`, `try_dodger`) |
| `safari_prompt_link_copied` | Copy the link on that sheet | `app`, `trigger`, `copied` (false when the clipboard refused and the address was shown instead) |
| `safari_prompt_dismissed` | The sheet closed without moving to Safari | `app`, `trigger`, `action` (`not_now`, `continue` to the app in the in-app browser, `escape`, `backdrop`) |
| `waitlist_joined` | Waitlist form accepted | `neighborhood` |
| `install_prompt_shown` | iPhone install screen, in-app browser screen, or Android install button | `surface` |
| `install_prompt_dismissed` | Continue in browser, or the Android prompt declined | `surface` |
| `install_added_to_home_screen` | Android prompt accepted, or the first launch from the Home Screen (iPhone has no install event). Once per device | `method` (`prompt` or `first_launch`), `surface` |

## Activation

| Event | When | Properties |
|---|---|---|
| `walkthrough_started` | Onboarding opens | `entry_point` (`browser` or `home_screen`) |
| `walkthrough_step_viewed` | Each onboarding step shown | `step_name` (`welcome`, `install`, `car`, `pick`, `reminders`, `android`), `step_index` |
| `walkthrough_step_completed` | A step finished | `step_name`, `step_index`, `method` (on `car`: `location`, `map` or `not_parked`) |
| `walkthrough_skipped` | Not now on the Android install step | `step_name`, `step_index` |
| `walkthrough_completed` | Onboarding finished | `steps_completed_count`, `time_on_walkthrough_seconds`, `parked` (a spot was saved) |
| `home_set` | Home and walk distance saved (HomeSetup: first Find a spot, or You → Home and walking distance) | `home_from_search`, `walk_minutes` (5, 10, 15 or null), `custom_rings` |
| `location_permission_prompted` | Dodger's own location ask is shown | `permission_context` (`park`, `route`, `follow`), `previously_denied` |
| `location_ask_skipped` | Not now on that ask | `permission_context`, `previously_denied` |
| `report_sent` | This looks wrong form sent and accepted | `reason` |
| `feedback_sent` | Send feedback (You tab) sent and accepted | `screen`, `screenshot` (a picture was attached), `length` (characters; the text itself isn't sent) |
| `sign_photo_sent` | A sign photo was sent from Save spot and the server stored it (only with Send this photo to Dodger on) | `size_kb` (after shrinking), `no_data` (the block has no sign data) |
| `sign_photo_share_changed` | Send this photo to Dodger (Save spot) or Send sign photos to Dodger (You → Privacy) turned on or off | `on`, `surface` (`save_spot` or `privacy`) |
| `location_permission_granted` | First position fix after it wasn't granted | `permission_context` |
| `location_permission_denied` | The system prompt was refused | `permission_context` |
| `route_requested` | Find a spot (or a preview for later) tapped | `mode`, `near_other`, `later` |
| `route_generated` | A route is planned, including each revision on the reveal | `route_id`, `mode`, `near_other`, `revision`, `stops`, `route_distance_km` |
| `route_generation_failed` | Planning threw | `mode`, `later`, `failure_reason` |
| `drive_started` | The drive opens on a new route | `route_id`, `mode`, `view`, `voice` (spoken guidance on, DODGER-258) |
| `route_follow_abandoned` | End tapped during a drive without saving a spot | `route_id`, `minutes_driving`, `progress_km` |
| `route_end_reached` | GPS shows the car at the end of the route's last block with no spot saved; the drive offers to keep looking | `route_id`, `view` (`map` or `3d`), `minutes_driving` |
| `camera_heads_up_shown` | The drive card shows a suspected camera line (speed or red light camera, or a bus lane in force with cameras), once per camera per drive (DODGER-252) | `route_id`, `kind` (`speed`, `redLight` or `busLane`), `fixed` (bus lane: a fixed DOT camera, not only bus cameras; null otherwise), `view` (`map` or `3d`) |
| `voice_toggled` | The driver turns spoken guidance on or off with the drive card's speaker button (DODGER-258) | `on`, `view` (`map` or `3d`) |
| `route_extended` | More blocks planned onto a drive | `route_id`, `source` (`end_prompt` or `last_stop`) |
| `route_rerouted` | Off the route for a few seconds (a wrong turn, or driving from somewhere other than where the route starts) and a new route from the phone is drawn | `route_id`, `joined` (had been on the route before leaving it), `stops` |
| `route_reroute_failed` | Planning a new route after leaving one failed; the drive says so and tries again | `route_id`, `failure_reason` |
| `spot_saved` | A parked spot is saved. The first one on the device is activation | `route_id`, `from_drive`, `first_time_activation`, `time_to_value_seconds` (first only, from first seen), `runway_hours`, `search_minutes`, `park_guess` (saved from Dodger asking whether you parked), `no_rules` (the block side has no rules on file, so no move time), `no_sweep` (saved in an area with no sweeping) |
| `spot_corrected` | My car is somewhere else on the route review: the saved spot was wrong and the car is on another block. The same stay, not a move, so no `moved_car` or `spot_saved` | `runway_hours` (from the new block), `distance_m` (old spot to new), `no_rules`, `no_sweep` |
| `park_guess_shown` | Dodger noticed a likely park and asked about it: during the drive (stopped 90 s, or walked away from the car), or on opening the app after a drive that never ended in Save spot | `when` (`drive` or `later`), `block_guessed`, `minutes_since_stop` |
| `park_guess_dismissed` | Still driving or Not parked on that ask | `when` |
| `car_moved_ask_shown` | Dodger asked "Did you move the car?" on the parked card, on opening or coming back to the app | `reason` (`drive`: a drive from the car never ended in Save spot; `driving`: phone far from the car at driving speed; `late`: the move time passed while the app was closed), `hours_since_seen`, `distance_m` (phone to car, when GPS was sampled) |
| `car_moved_ask_answered` | Moved the car or It’s still there on that ask | `reason`, `answer` (`moved` or `still_there`) |

## Reminders

| Event | When | Properties |
|---|---|---|
| `reminder_soft_ask_shown` | The push pitch is shown | `surface` |
| `push_permission_granted` / `push_permission_denied` | Answer to the system push prompt | `surface` |
| `reminder_created` | Push confirmed by the server for a spot, or reminders added to a calendar | `reminder_type` (`push` or `calendar`), `method`, `reminders_count`, `lead_time_minutes` |
| `reminder_received` | A push arrives on the device (service worker) | `reminder_type` (`push` or `test`), `kind` (`nightBefore`, which comes at the best time to move when there is one, `soon`, `now`, `skip` for "no sweeping tomorrow", `trip` for trip mode, or `test`) |
| `reminder_opened` | The app opens from a notification | `reminder_type`, `kind`, `action` |

## Best time to move and trip mode

| Event | When | Properties |
|---|---|---|
| `best_move_found` | This phone worked out a best time to move for the parked car (`src/ui/moveWindow.ts`): blocks near home finish their sweep before the move time and stay good well past it. Once per window found | `lead_hours` (window start to move time), `good_until_hours` (window start to how long those blocks stay good; null past 45 days) |
| `best_move_shown` | The parked card shows "Best time to move", calm stage only. Once per window per car | `lead_hours` |
| `trip_opened` | The trip screen (Going away) opens | `from` (`car` or `you`), `saved` (a trip was already set) |
| `trip_set` | Save trip, or Find a spot for the trip | `from`, `days`, `car_covers` (the parked spot lasts the trip), `blocks` (blocks in the walk that last it), `find` (Find a spot for the trip) |
| `trip_cleared` | Remove trip | `from` |

A drive for a trip sends `route_requested` and `route_generated` with `mode: trip`.

## Accounts

| Event | When | Properties |
|---|---|---|
| `account_ask_shown` | The sign-in screen opens | `surface` (`gate`, `you`, `install` from Sign in first on the iPhone install steps when a spot is saved in the browser, or `after_save` for the dev preview), `trigger` (`route`, `drive` or `save` from the gate) |
| `account_ask_dismissed` | Not now on the sign-in screen (a beta phone's one ask starts its free day) | `surface`, `step` (`email` or `code`), `trigger` |
| `account_wall_shown` | The account wall showed (signed out, past the free day; `src/ui/accountGate.ts`) | `surface`, `trigger` (`route`, `drive` or `save`) |
| `account_wall_signed_in` | Signed in from the wall (also sends `signed_in`); what was tapped goes on | `trigger` |
| `account_wall_left` | Back at the wall, the app going to the background with the wall up (once per showing), or a failure on Dodger's side turning the wall into the ask with Not now | `trigger`, `step` (`email` or `code`), `reason` (`back`, `background` or `server_error`), `status` (server_error only) |
| `account_code_sent` | A sign-in code was emailed | `surface`, `again` |
| `account_error` | Sending a code or signing in failed for a reason the person can't fix (a rejected request, an unexpected status) | `stage` (`send`, `code`), `status`, `code` (the server's error code, if any) |
| `signed_in` | Signed in with the code | `surface` |
| `signed_out` | Sign out in the You tab | |
| `account_deleted` | Delete account went through | |

## Retention

| Event | When | Properties |
|---|---|---|
| `app_opened` | Once per app session; use it for weekly retention | `from_push`, `onboarded`, `days_since_first_seen` |
| `moved_car` | The car left its spot (Moved the car) | `ticket`, `stay_hours` (parked to moved), `runway_hours_at_park` (how long the spot was good for when saved; null with no move time in 45 days), `hours_before_deadline` (move time minus now; negative when moved after it, null with no move time), `deadline_kind` (`cleaning`, `meter`, …), `from_drive` (saved after a drive), `score` (0–100, null on old spots) |
| `returned_next_cleaning_day` | The app opened on the parked car's move day. Once per spot | `from_push` |

## Stats and the Victory Lap

| Event | When | Properties |
|---|---|---|
| `stats_viewed` | The Stats tab opens | `parked`, `moves_total`, `days_since_first_spot` (null before the first spot) |
| `record_set` | Moved the car sets a personal record (`src/engine/record.ts`) | `kind` (`longest_stay`; `fewest_moves_month` is defined but a month can only set it once it's over, so it isn't sent yet), `first` (the first record of that kind) |
| `lap_shown` | The Victory Lap, or the plain note after a search of 25 minutes or more, opens after Save spot | `kind` (`lap` or `note`), `lap_index` (laps and notes shown on this device, this one included), `autoplay` (the drive replays; false with reduced motion or nothing to replay) |
| `lap_closed` | Done, Esc or a tap outside closes it | `kind`, `seconds_open`, `skipped` (a tap skipped the replay to the result) |
| `lap_replayed` | Replay on the lap | `surface` (`lap`) |
| `lap_shared` | Share on the lap hands a file to the share sheet (or downloads it) | `format` (`video` or `still`) |

## Key reports

- Acquisition funnel: `landing_page_viewed` → `try_dodger_clicked` → `walkthrough_started` → `walkthrough_completed` → `route_generated` → `spot_saved`, broken down by `first_utm_source` or `first_referrer_domain`. For social traffic on iPhone: `safari_prompt_shown` → `landing_page_viewed` with `from_in_app` set (the same visitor arrives in Safari with a new device id, so compare counts by `utm_campaign`, not by person).
- Activation: `spot_saved` where `first_time_activation` is true, and the median of `time_to_value_seconds`.
- Weekly retention: first event `spot_saved`, return event `app_opened` (or `spot_saved` for repeat parks).
- Reminder health: `reminder_created` (push) → `reminder_received` → `reminder_opened` → `moved_car`.
- Fewer moves (the success metric): per device, the average `stay_hours` on `moved_car`, and `moved_car` per 30 days. `hours_before_deadline` below zero counts moves after the move time; very large values suggest early moves.
