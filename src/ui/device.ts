const KEY = 'dodger.deviceId'

/**
 * An anonymous id for this install, made on first launch. It's how the push server finds this device's
 * subscription and spot; there's no account behind it. Clearing site data makes a new one.
 */
export function deviceId(): string {
  let id = localStorage.getItem(KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(KEY, id)
  }
  return id
}
