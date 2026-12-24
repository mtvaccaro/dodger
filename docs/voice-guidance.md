# Spoken guidance (DODGER-258)

During a drive Dodger says short lines through the browser's speech synthesis (`speechSynthesis`, no paid voice service), so the driver can keep their eyes on the road.

## What it says, and when

`nextLine` in `src/engine/voice.ts` picks at most one line at a time, most important first:

| Line | When |
|---|---|
| "Turn left onto 5th Avenue." (also right, "Make a U-turn onto …") | 120 m before the corner, never in the last 8 m. Straight on is never said. |
| "Off the route. Finding a new way." | Once per route, when a reroute starts. Off the route, nothing else is said. |
| The drive card's camera line ("Suspected speed camera ahead. Drive safely.") | Once per camera per drive. |
| "End of the route. Keep looking, or end the drive." | Once, on reaching the end without parking. |
| "Next block on your right is good until Thursday at 8 AM." | 150 m before the block to check. Both sides, no sweep for 45 days and no sweeping areas have their own wording. |

Rules: a line is said only when nothing else is being said; a line whose moment passed meanwhile is dropped, never queued; no key is said twice, and no text is said again within 90 s (so a reroute doesn't repeat the turn just heard). Nothing is said before the car is on the route.

The browser side is `src/ui/voice.ts` (on/off, iPhone unlock, picking a US English voice) and `src/ui/useVoiceGuide.ts` (calls `nextLine` on every change and when a line ends). Home feeds it the same steps, progress, reroute state and camera the drive card uses, so the map and 3D views say the same things.

## On and off

A square button in the drive card's button row (speaker icon, `aria-label="Voice guidance"`, `aria-pressed`). Remembered on the phone in `dodger.voice`; not synced to the account, since it depends on the car and the phone.

The default is on. The point of the feature is that the driver doesn't look at the screen, so a driver who never finds the toggle should still get it; Google Maps, Apple Maps and Waze speak by default, so that's what drivers expect; and the first line follows the driver's own tap on Start driving, so it never starts unprompted. One tap turns it off for good. `drive_started` carries `voice` and `voice_toggled` records changes, so the default can be judged from data.

iPhone plays speech only after a tap has started some speech, so Start driving and the toggle speak an empty, silent line (`unlockVoice`). A drive opened without a tap in this visit (a reminder link that opens straight into the drive, `?drive=`, the simulator's auto-tap) stays silent until the driver taps the toggle or Start driving.

## Known limits of browser speech

- Safari doesn't duck music for `speechSynthesis`; the line plays over it.
- A Home Screen app in the background, or a locked phone, doesn't speak. Speech works while Dodger is on screen.
- Voices differ by phone. `pickVoice` prefers a local US English voice, then an enhanced or premium one.
- Chrome on desktop needs a tap in the tab before it speaks; the simulator's app tab gets one when Matt taps Find a spot.

## Testing

- Dev server and previews: `?voice=on|off` sets it for the visit; `?voice=log` says nothing and logs each line to the console and `window.__voiceLog`.
- The simulator logs each line as `voice` in What happened; `e2e/sim.spec.ts` checks one is said during the drive.
- Unit tests: `tests/voice.test.ts`.
- Tests never make a sound: under automation (`navigator.webdriver`) the app logs lines instead of speaking, and the Chromium e2e projects run with `--mute-audio`. To try speech on a laptop, use `?voice=log` unless you mean to hear it.

## CarPlay and Android Auto, later

Not built. What they would need, as of December 2026:

CarPlay
- A native iOS app (the Capacitor spike) with a CarPlay entitlement from Apple, requested on the developer site; Apple decides the app type.
- The parking type (`com.apple.developer.carplay-parking`) fits finding parking and gives the point-of-interest template (a list of places on a map Apple draws). It does not allow turn-by-turn guidance or a custom-drawn map.
- Dodger's drive (a route past blocks with turn prompts) is navigation. That needs the navigation entitlement (`com.apple.developer.carplay-maps`): the app draws its own map in a CarPlay window, shows maneuvers with `CPManeuver` in `CPMapTemplate`, and plays voice prompts itself with `AVSpeechSynthesizer` on an audio session in the voice prompt mode, which ducks music. Apple grants this to navigation apps; Dodger would have to argue the case.
- `nextLine` carries over unchanged: the native side feeds it the same steps and progress and speaks the text.

Android Auto
- A native Android app using the Android for Cars App Library.
- Parking now falls under the point-of-interest category (`androidx.car.app.category.POI`; the old parking category is deprecated since library 1.3): place list on a library-drawn map, no turn-by-turn.
- Turn-by-turn needs the navigation category and its Navigation template (the app draws the map). Voice prompts are the app's job: Android text-to-speech with transient audio focus that ducks other audio.

Either way the first step is the native app shell; the web drive can't reach the car's screen.

Sources: [CarPlay App Programming Guide](https://developer.apple.com/carplay/documentation/CarPlay-App-Programming-Guide.pdf), [CarPlay parking](https://developer.apple.com/documentation/carplay/parking), [Requesting CarPlay entitlements](https://developer.apple.com/documentation/carplay/requesting-carplay-entitlements), [CarPlay Navigation App Programming Guide](https://developer.apple.com/carplay/documentation/CarPlay-Navigation-App-Programming-Guide.pdf), [Android for Cars: POI apps](https://developer.android.com/training/cars/apps/poi), [Android for Cars: navigation and POI apps](https://developers.google.com/cars/design/android-auto/apps/nav-apps).
