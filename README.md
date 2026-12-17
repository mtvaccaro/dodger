# Dodger

Street parking in Brooklyn means frequently moving your car for street sweeping. New Yorkers circle the block, hoping for a spot that won't need moving again tomorrow. Dodger helps you find the best spots close to home. It generates the optimal route to help you find you the nearest to your home with the longest legal parking duration, then reminds you when it's time to move. No more guessing, hoping, praying.

<p align="center">
  <img src="site/screens/2-zones.jpg" width="24%" alt="Onboarding: drag rings around home to set how far you'll walk">
  <img src="site/screens/6-drive.jpg" width="24%" alt="Turn-by-turn drive past the best curbs, with each side's score">
  <img src="site/screens/10-parked.jpg" width="24%" alt="Parked: countdown to the next sweep">
  <img src="site/screens/11-alerts.jpg" width="24%" alt="Reminders the night before and before the sweep">
</p>

## How it works

1. **Tell it how far you'll walk.** Drag three rings around home: green is a spot you'd always take, yellow is fine, red is only if nothing closer turns up.
2. **Tap Find a spot.** Dodger plans a loop through the nearby blocks that passes the most legal curb, and drives you through it stop by stop. Each block shows a score for its left and right curb.
3. **Tap Parked here.** You get a countdown to the next sweep and reminders the night before, 45 minutes before (with your next drive ready) and 10 minutes before. They can go to your calendar, so they work with the app closed.

## What makes a spot good

Each curb gets a score out of 10, built from three things:

- **Runway (40%)**: how long the curb stays legal compared with the best on offer right now. Five days or more earns full marks.
- **Walk (45%)**: full marks only on or next to your block, sliding down through your green, yellow and red rings.
- **Curb (15%)**: half off when a loading zone or school-day rule covers part of the curb. The drive then tells you which end to park toward.

## The hard parts

- **Reading the signs.** NYC publishes every parking sign as data, but a sign's coordinates sit on the street centerline. Dodger works out which curb a sign belongs to from its recorded side of street, then snaps it to the right block face.
- **The city's calendar.** Sweeping is suspended on dozens of holidays, and some rules apply only on school days, so the app carries the alternate-side suspension calendar and the school calendar through 2027.
- **Routing for coverage, not distance.** The router looks for the drive that passes the most high-scoring curb soonest, penalizing U-turns. It runs in a Web Worker so the map never stutters.
- **Working in a parking garage.** It's an installable web app that keeps working offline, with all your data stored on your phone.

## Built with

React, TypeScript and Vite; MapLibre GL with OpenFreeMap tiles; Zustand with IndexedDB storage; Vitest for the routing and rules engine; Playwright smoke tests at iPhone size, including an offline reload. The engine in `src/engine/` is plain TypeScript with no browser dependencies, so it can move into a native app unchanged.

Data: NYC DOT Parking Regulation Locations and Signs, NYC fire hydrants, MapPLUTO (residential units), Citi Bike stations, and OpenStreetMap streets.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173/app/, also on your LAN for phone testing
npm test           # engine tests
npm run e2e        # Playwright smoke tests (run `npx playwright install chromium` once)
npm run build-data # refresh public/data/parkslope.json from NYC Open Data and OpenStreetMap
```

`/app/gps.html` on the dev server is a fake GPS: drop or drag a pin, or drive the current route, and the app follows it.

---

Designed and built by [Matt Vaccaro](https://github.com/mtvaccaro).
