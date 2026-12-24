/** The commit and build time, set in vite.config.ts. */
declare const __BUILD__: string
/** The drive simulator's hooks are compiled in (dev server, Vercel previews, DODGER_SIM=1); false in production. */
declare const __SIM__: boolean
/** Built for the iOS app (Capacitor, DODGER_NATIVE=1); false for the web. */
declare const __NATIVE__: boolean
