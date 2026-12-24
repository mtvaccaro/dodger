/**
 * The iOS app (Capacitor, docs/native-ios.md). Its page is served from the app's own files at capacitor://localhost,
 * so the server lives elsewhere: `/api/...` calls go to dodger.nyc, and links meant for other apps or people use the
 * site's address. Everything here is a no-op in the web build, where `__NATIVE__` is false.
 */

/** The site: where the API, shared links and calendar files live. The page's own origin on the web. */
export const webOrigin = (): string =>
  __NATIVE__ ? (import.meta.env.VITE_NATIVE_ORIGIN ?? 'https://dodger.nyc') : location.origin

/** The app's address on the site, for links that leave this phone (calendar, shared text). */
export const webAppUrl = (): string => (__NATIVE__ ? `${webOrigin()}/app/` : `${location.origin}${import.meta.env.BASE_URL}`)

/**
 * Sends relative `/api/` requests to the site. Capacitor's native HTTP (CapacitorHttp in capacitor.config.ts) then
 * carries them, so the browser's cross-origin rules don't apply. Call once, before anything fetches.
 */
export function installNativeFetch() {
  if (!__NATIVE__) return
  const inner = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && input.startsWith('/api/')) return inner(webOrigin() + input, init)
    return inner(input, init)
  }
}
