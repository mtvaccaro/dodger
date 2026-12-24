import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The iOS app (spike, docs/native-ios.md): the web app built with DODGER_NATIVE=1 into dist-native/ and bundled in a
 * native shell. `npm run build:ios` builds and copies it into ios/.
 */
const config: CapacitorConfig = {
  appId: 'nyc.dodger.app',
  appName: 'Dodger',
  webDir: 'dist-native',
  ios: {
    // The app pads itself for the notch and home indicator (env(safe-area-inset-*)), as on the Home Screen.
    contentInset: 'never',
    backgroundColor: '#080d12',
  },
  plugins: {
    // fetch and XHR go through iOS's own networking, so calls to https://dodger.nyc need no CORS headers.
    CapacitorHttp: { enabled: true },
  },
}

export default config
