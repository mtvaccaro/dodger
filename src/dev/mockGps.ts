import { haversineMeters, type LngLat } from '../engine/geo.ts'

/** What the app is showing, for the drop-a-pin tool to draw. */
export type Scene = {
  /** The route as the app draws it: features with `kind` (done, leg, next) and `fade`. */
  route: GeoJSON.FeatureCollection<GeoJSON.LineString> | null
  /** The whole drive in order, for the tool's "Drive it" button. */
  polyline: LngLat[] | null
  home: LngLat | null
  car: LngLat | null
}

/** A pin from the tool, or null to go back to real GPS. */
type Pin = { lng: number; lat: number } | null

/**
 * Dev only: the drop-a-pin tool (/gps.html) stands in for GPS. Real GPS is used only after "Use real GPS": a
 * laptop's Wi-Fi location wanders, and a phone on the LAN dev server can't get GPS over plain http anyway.
 */
export function installMockGps() {
  const geo = navigator.geolocation
  if (!geo || typeof EventSource === 'undefined') return
  const real = {
    get: geo.getCurrentPosition.bind(geo),
    watch: geo.watchPosition.bind(geo),
    clear: geo.clearWatch.bind(geo),
  }
  let mock: GeolocationPosition | null = null
  /** Until the tool says "Use real GPS", there's no position without a pin. */
  let useReal = false
  const watchers = new Map<number, { ok: PositionCallback; realId: number }>()
  let nextId = 1_000_000
  const emit = () => mock && watchers.forEach((w) => w.ok(mock!))

  new EventSource('/__gps/events').addEventListener('pos', (e) => {
    const pin = JSON.parse((e as MessageEvent<string>).data) as Pin | 'real'
    useReal = pin === 'real'
    mock = pin && pin !== 'real' ? toPosition([pin.lng, pin.lat], mock) : null
    emit()
  })
  // Real GPS reports about once a second even when standing still; parking detection relies on that.
  setInterval(() => {
    if (!mock) return
    mock = toPosition([mock.coords.longitude, mock.coords.latitude], mock)
    emit()
  }, 1000)

  geo.getCurrentPosition = (ok, err, opts) => {
    if (mock) setTimeout(() => ok(mock!), 0)
    else if (useReal) real.get(ok, err, opts)
    else setTimeout(() => err?.({ code: 2, message: 'No pin dropped in /gps.html' } as GeolocationPositionError), 0)
  }
  geo.watchPosition = (ok, err, opts) => {
    const id = nextId++
    const realId = real.watch(
      (p) => !mock && useReal && ok(p),
      (e) => !mock && useReal && err?.(e),
      opts,
    )
    watchers.set(id, { ok, realId })
    if (mock) setTimeout(() => mock && ok(mock), 0)
    return id
  }
  geo.clearWatch = (id) => {
    const w = watchers.get(id)
    if (w) real.clear(w.realId)
    watchers.delete(id)
  }
}

/** Tell the drop-a-pin tool what the app is showing. */
export function postScene(scene: Scene) {
  void fetch('/__gps/scene', { method: 'POST', body: JSON.stringify(scene) }).catch(() => {})
}

/** When the pin last moved: speed is measured between moves, not from the once-a-second repeat in between. */
let movedAt = 0

function toPosition(p: LngLat, prev: GeolocationPosition | null): GeolocationPosition {
  const now = Date.now()
  let speed = 0
  let heading: number | null = null
  if (prev) {
    const from: LngLat = [prev.coords.longitude, prev.coords.latitude]
    const d = haversineMeters(from, p)
    const dt = (now - (movedAt || prev.timestamp)) / 1000
    if (d > 0.5 && dt > 0) {
      speed = d / dt
      movedAt = now
      const y = (p[1] - from[1]) * 110_540
      const x = (p[0] - from[0]) * 84_300
      heading = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360
    } else {
      heading = prev.coords.heading
      // Between two moves of a pin being driven or walked, it's still moving at that speed.
      if (now - movedAt < 1500) speed = prev.coords.speed ?? 0
    }
  }
  const coords = {
    latitude: p[1],
    longitude: p[0],
    accuracy: 5,
    altitude: null,
    altitudeAccuracy: null,
    heading,
    speed,
  }
  return {
    coords: { ...coords, toJSON: () => coords },
    timestamp: now,
    toJSON: () => ({ coords, timestamp: now }),
  } as GeolocationPosition
}
