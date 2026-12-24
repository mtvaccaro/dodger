/**
 * A Home Screen app has no reload button, so a new version would otherwise wait until the app is fully closed and
 * opened again. The service worker installs a new version as soon as it sees one (skipWaiting, clientsClaim); this
 * reloads the page onto it at a moment that can't interrupt anything: not during a drive or a route, not with a sheet
 * or dialog open, not while typing. Until then it waits, and tries again when the app comes back to the front or the
 * thing holding it ends. Each return to the app also asks the server whether there's a newer version.
 */
const holds = new Set<string>()
let pending = false

const typing = () => {
  const el = document.activeElement
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
}
const safe = () => holds.size === 0 && !document.querySelector('[aria-modal="true"]') && !typing()

function reloadIfSafe() {
  if (pending && safe()) location.reload()
}

/** Keep the current version while `key` is on (a drive, a route), and switch over once nothing holds it. */
export function holdUpdate(key: string, on: boolean) {
  if (on) holds.add(key)
  else holds.delete(key)
  reloadIfSafe()
}

export function watchForUpdates() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return
  // The first install also takes control; that's not an update, so there's nothing to reload.
  const hadController = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return
    pending = true
    reloadIfSafe()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    reloadIfSafe()
    navigator.serviceWorker
      .getRegistration()
      .then((r) => r?.update())
      .catch(() => {})
  })
}
