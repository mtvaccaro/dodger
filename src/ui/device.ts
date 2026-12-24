const KEY = 'dodger.deviceId'

/**
 * An anonymous id for this install, made on first launch. It's how the push server finds this device's
 * subscription and spot; there's no account behind it. Clearing site data makes a new one.
 */
export function deviceId(): string {
  let id = localStorage.getItem(KEY)
  if (!id) {
    id = uuid()
    localStorage.setItem(KEY, id)
  }
  return id
}

/**
 * A random v4 UUID. `crypto.randomUUID` only exists on secure origins (HTTPS or localhost), and a phone loading the
 * dev server over the LAN is neither; `getRandomValues` works everywhere.
 */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
