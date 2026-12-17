# Dodger

Mobile-first web app for sweeping Park Slope street parking: it drives you past the legal curb with the longest ticket-free runway, nearest home first, then reminds you when to move. No account or server; everything stays on your phone.

```bash
npm install
npm run dev        # http://localhost:5173, also on your LAN for phone testing
npm test           # engine tests
npm run e2e        # Playwright smoke tests (run `npx playwright install chromium` once)
npm run build-data # refresh public/data/parkslope.json from NYC Open Data and OpenStreetMap
```

Data: NYC DOT Parking Regulation Locations and Signs, NYC fire hydrants, MapPLUTO (residential units), Citi Bike stations, and OpenStreetMap streets. Map tiles from OpenFreeMap.
