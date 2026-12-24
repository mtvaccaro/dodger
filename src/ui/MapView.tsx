import { notesOn } from './noteTool.ts'
import { Car, House, MapPin, Smartphone } from 'lucide-react'
import { createRoot, type Root } from 'react-dom/client'
import { BRAND, INK, PAINT_COLOR, alpha } from './colors.ts'
import { zoneGlow, type ZoneRing } from './zoneRings.ts'
import { STREET_LABELS, styleStreetLabels } from './streetLabels.ts'
import type { FeatureCollection, LineString, Polygon } from 'geojson'
import * as maplibregl from 'maplibre-gl'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'
import { ensureView } from './dataset.ts'
import { quietFix } from './location.ts'

// MapLibre locates its worker with a computed URL Vite can't see; bundle it explicitly and point MapLibre at it.
maplibregl.setWorkerUrl(maplibreWorkerUrl)

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'
const EMPTY: FeatureCollection<LineString> = { type: 'FeatureCollection', features: [] }

type Props = {
  faces?: FeatureCollection<LineString>
  route?: FeatureCollection<LineString>
  /** Space the bottom sheet covers, so fitting the route keeps it visible. */
  bottomInset?: number
  home?: LngLat | null
  car?: LngLat | null
  /** Where you are, shown during a drive. */
  me?: LngLat | null
  /** Your direction of travel in degrees from north, when known; turns the car marker to face it. */
  meHeading?: number | null
  /** Before you've joined the route: a dashed line from the car to where it begins. */
  approach?: LngLat[] | null
  /** Where the route begins, marked until you're on it. */
  start?: LngLat | null
  /** Points to keep in view when there's no route, e.g. home and the parked car. */
  frame?: LngLat[]
  /** Highlight the car (the parked-car card is showing). */
  carActive?: boolean
  /**
   * Paint mode: one finger (or the mouse) swiped across the map calls this for each block-face it passes; two fingers
   * still pan and zoom.
   */
  onPaint?: (p: LngLat, start: boolean) => void
  /** Paint squares (Settings): polygons with a `state` of 'always', 'never' or ''. */
  squares?: FeatureCollection<Polygon>
  /** Hands over the map once it's loaded, for overlays drawn in screen space. */
  onMap?: (map: maplibregl.Map) => void
  /** The whole drive ahead in layers, later over earlier; replaces the route line while shown. */
  fullRoute?: LngLat[][] | null
  /** Soft walk-zone rings around home, largest first; empty to hide them. */
  rings?: ZoneRing[]
  /** Where you're headed, when parking near somewhere other than home. */
  dest?: LngLat | null
  /** Where the phone was last seen, when Dodger asks about a park it couldn't place on a block. */
  lastSeen?: LngLat | null
  /** While driving: keep these points in view with the map turned to this heading. */
  follow?: { bearing: number; points: LngLat[] } | null
  /** Changes with each new route (a reroute, say): following picks up again even if a pan had paused it. */
  followKey?: number
  /** Where the map opens when there's no home: the car, say. With neither, it opens on the phone's location when that's allowed. */
  center?: LngLat | null
  /** Fly here whenever it changes, such as a place picked in search. */
  focus?: LngLat | null
  /** How close a focus flies in (at least): 16 by default; the first-run pick goes closer so blocks are easy to tap. */
  focusZoom?: number
  /** Something else is moving the camera (the route being built): fit, follow, frame and focus all wait. */
  held?: boolean
  /** The 3D street covers the map and moves its camera: don't follow the drive underneath. */
  still?: boolean
  onMapClick?: (p: LngLat) => void
  onFaceClick?: (faceId: string, p: LngLat) => void
}

export function MapView({
  faces = EMPTY,
  route = EMPTY,
  bottomInset = 0,
  home,
  car,
  me,
  meHeading,
  approach,
  start,
  frame,
  carActive,
  dest,
  lastSeen,
  rings,
  fullRoute,
  onMap,
  onPaint,
  squares,
  follow,
  followKey,
  focus,
  focusZoom = 16,
  center,
  held,
  still,
  onMapClick,
  onFaceClick,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const initialCenter = useRef(home ?? center ?? car ?? me ?? null)
  const handlers = useRef({ onMapClick, onFaceClick })
  useEffect(() => {
    handlers.current = { onMapClick, onFaceClick }
  })

  useEffect(() => {
    if (!container.current) return
    let moved = false
    const m = new maplibregl.Map({
      container: container.current,
      style: STYLE_URL,
      center: initialCenter.current ?? PARK_SLOPE_CENTER,
      zoom: initialCenter.current ? 15.5 : 14.3,
      attributionControl: { compact: true },
      // The Note tool draws the screen; the map only shows up in that picture if its pixels are kept.
      ...(notesOn() ? { canvasContextAttributes: { preserveDrawingBuffer: true } } : {}),
    })
    if (import.meta.env.DEV) (window as unknown as { __map: maplibregl.Map }).__map = m
    // Nothing to open on: go to the phone if location is already allowed, unless the map has moved by then.
    if (!initialCenter.current) {
      m.once('movestart', () => (moved = true))
      quietFix().then((p) => {
        if (p && !moved) m.jumpTo({ center: p, zoom: 15.5 })
      })
    }
    m.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true }), 'bottom-right')
    // Restyle street names as soon as the style is parsed, so the basemap's own never flash up first.
    m.once('styledata', () => styleStreetLabels(m))
    m.on('load', () => {
      m.addSource('faces', { type: 'geojson', data: EMPTY })
      m.addSource('route', { type: 'geojson', data: EMPTY, lineMetrics: true })
      m.addSource('approach', { type: 'geojson', data: EMPTY })
      m.addImage('chevron', chevron(), { pixelRatio: 2 })
      const faceWidth: maplibregl.ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        14,
        ['*', ['get', 'width'], 1.5],
        17,
        ['*', ['get', 'width'], 4],
      ]
      const faceOffset: maplibregl.ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        14,
        ['*', ['get', 'offset'], 2],
        17,
        ['*', ['get', 'offset'], 7],
      ]
      m.addLayer({
        id: 'faces',
        type: 'line',
        source: 'faces',
        filter: ['!=', ['get', 'dashed'], true],
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-opacity': ['get', 'opacity'],
          'line-width': faceWidth,
          'line-offset': faceOffset,
        },
      })
      // Curbs with no sign data: dashed, so unknown doesn't look like empty.
      m.addLayer({
        id: 'faces-unknown',
        type: 'line',
        source: 'faces',
        filter: ['==', ['get', 'dashed'], true],
        layout: { 'line-cap': 'butt' },
        paint: {
          'line-color': ['get', 'color'],
          'line-dasharray': [1.2, 1.6],
          'line-opacity': ['get', 'opacity'],
          'line-width': faceWidth,
          'line-offset': faceOffset,
        },
      })
      // The leg to drive now (bright, with arrows), the next few legs fading out, and the part already driven (gray).
      // Offset a little to
      // the right of travel, so a street driven both ways shows two lines.
      const routeOffset: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14, 1.5, 17, 4]
      const isLeg: maplibregl.ExpressionSpecification = ['==', ['get', 'kind'], 'leg']
      // From the car to the start of the route: dashed, since it's yours to drive however you like.
      m.addLayer({
        id: 'approach',
        type: 'line',
        source: 'approach',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': BRAND.yellow,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 2, 17, 4],
          'line-dasharray': [0.1, 2],
        },
      })
      m.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        filter: isLeg,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': INK.black,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 6, 17, 11],
          'line-offset': routeOffset,
        },
      })
      m.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        filter: ['!=', ['get', 'kind'], 'next'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['match', ['get', 'kind'], 'done', INK.line2, BRAND.yellow],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            14,
            ['match', ['get', 'kind'], 'leg', 3.5, 2],
            17,
            ['match', ['get', 'kind'], 'leg', 7, 'next', 4, 3],
          ],
          'line-opacity': ['match', ['get', 'kind'], 'leg', 1, 'next', ['get', 'fade'], 0.5],
          'line-offset': routeOffset,
        },
      })
      // The start of the leg after this one, fading to nothing: the drive goes on, but that's for later.
      m.addLayer({
        id: 'route-next',
        type: 'line',
        source: 'route',
        filter: ['==', ['get', 'kind'], 'next'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 2.5, 17, 5],
          'line-gradient': [
            'interpolate',
            ['linear'],
            ['line-progress'],
            0,
            alpha(BRAND.yellow, 0.7),
            1,
            alpha(BRAND.yellow, 0),
          ],
          'line-offset': routeOffset,
        },
      })
      m.addLayer({
        id: 'route-arrows',
        type: 'symbol',
        source: 'route',
        filter: isLeg,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 14, 50, 17, 90],
          'icon-image': 'chevron',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 17, 1],
          'icon-rotation-alignment': 'map',
          'icon-offset': ARROW_OFFSET,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      })
      if (m.getLayer(STREET_LABELS)) m.moveLayer(STREET_LABELS)
      setMap(m)
    })
    // Streets load as tiles: fetch the ones in view wherever the map is moved, so blocks show up to be tapped anywhere
    // Dodger covers, not just around the car and home (src/ui/dataset.ts).
    const loadView = () => {
      const b = m.getBounds()
      void ensureView([b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()], m.getZoom())?.catch(() => {})
    }
    m.on('load', loadView)
    m.on('moveend', loadView)
    m.on('click', (e) => {
      const hit = m.getLayer('faces')
        ? m.queryRenderedFeatures(
            [
              [e.point.x - 8, e.point.y - 8],
              [e.point.x + 8, e.point.y + 8],
            ],
            { layers: ['faces', 'faces-unknown'] },
          )[0]
        : undefined
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat]
      if (hit && handlers.current.onFaceClick) handlers.current.onFaceClick(String(hit.properties.id), p)
      else handlers.current.onMapClick?.(p)
    })
    return () => {
      moved = true
      m.remove()
    }
  }, [])

  useEffect(() => {
    ;(map?.getSource('faces') as maplibregl.GeoJSONSource | undefined)?.setData(faces)
  }, [map, faces])

  useEffect(() => {
    if (map) onMap?.(map)
  }, [map, onMap])

  const paintRef = useRef(onPaint)
  useEffect(() => {
    paintRef.current = onPaint
  })
  const painting = !!onPaint
  useEffect(() => {
    if (!map || !painting) return
    map.dragPan.disable()
    const el = map.getCanvasContainer()
    const touches = new Set<number>()
    let stroke = false
    const hit = (e: PointerEvent, start: boolean) => {
      const r = el.getBoundingClientRect()
      const p = map.unproject([e.clientX - r.left, e.clientY - r.top])
      paintRef.current?.([p.lng, p.lat], start)
    }
    const down = (e: PointerEvent) => {
      touches.add(e.pointerId)
      // A second finger means pan or zoom, not paint.
      stroke = touches.size === 1
      if (stroke) hit(e, true)
    }
    const move = (e: PointerEvent) => {
      if (stroke && touches.size === 1 && (e.buttons || e.pointerType === 'touch')) hit(e, false)
    }
    const up = (e: PointerEvent) => {
      touches.delete(e.pointerId)
      if (!touches.size) stroke = false
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      map.dragPan.enable()
    }
  }, [map, painting])

  // Paint squares: a soft fill in the paint color, a faint outline on the empty ones so you can see where to tap.
  useEffect(() => {
    if (!map) return
    const src = map.getSource('squares') as maplibregl.GeoJSONSource | undefined
    if (!squares) {
      for (const id of ['squares-fill', 'squares-line']) if (map.getLayer(id)) map.removeLayer(id)
      if (src) map.removeSource('squares')
      return
    }
    if (src) {
      src.setData(squares)
      return
    }
    map.addSource('squares', { type: 'geojson', data: squares })
    const color: maplibregl.ExpressionSpecification = [
      'match',
      ['get', 'state'],
      'always',
      PAINT_COLOR.always,
      'never',
      PAINT_COLOR.never,
      INK.white,
    ]
    map.addLayer(
      {
        id: 'squares-fill',
        type: 'fill',
        source: 'squares',
        paint: { 'fill-color': color, 'fill-opacity': ['match', ['get', 'state'], '', 0.03, 0.32] },
      },
      'faces',
    )
    map.addLayer(
      {
        id: 'squares-line',
        type: 'line',
        source: 'squares',
        paint: {
          'line-color': color,
          'line-opacity': ['match', ['get', 'state'], '', 0.18, 0.9],
          'line-width': ['match', ['get', 'state'], '', 1, 2],
        },
      },
      'faces',
    )
  }, [map, squares])

  // The full route, one casing-and-line pair per layer: a later pass gets its own dark edge over an earlier one, so it
  // reads as crossing above it, like an overpass.
  useEffect(() => {
    if (!map) return
    for (const l of map.getStyle().layers ?? []) if (l.id.startsWith('full-')) map.removeLayer(l.id)
    if (map.getSource('full')) map.removeSource('full')
    if (!fullRoute?.length) return
    map.addSource('full', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: fullRoute.map((coordinates, level) => ({
          type: 'Feature',
          properties: { level },
          geometry: { type: 'LineString', coordinates },
        })),
      },
    })
    const offset: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14, 1.5, 17, 4]
    fullRoute.forEach((_, level) => {
      const filter: maplibregl.FilterSpecification = ['==', ['get', 'level'], level]
      // Later layers a touch brighter, so the order reads at a glance too.
      const t = fullRoute.length > 1 ? level / (fullRoute.length - 1) : 1
      map.addLayer({
        id: `full-casing-${level}`,
        type: 'line',
        source: 'full',
        filter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': INK.black,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 7, 17, 13],
          'line-offset': offset,
        },
      })
      map.addLayer({
        id: `full-line-${level}`,
        type: 'line',
        source: 'full',
        filter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': `hsl(48 97% ${51 + 22 * t}%)`, // ds-allow: score line steps, map only
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3.5, 17, 7],
          'line-offset': offset,
        },
      })
      map.addLayer({
        id: `full-arrows-${level}`,
        type: 'symbol',
        source: 'full',
        filter,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 14, 50, 17, 90],
          'icon-image': 'chevron',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 17, 1],
          'icon-rotation-alignment': 'map',
          'icon-offset': ARROW_OFFSET,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      })
    })
    if (map.getLayer(STREET_LABELS)) map.moveLayer(STREET_LABELS)
  }, [map, fullRoute])

  // The walk zones as one smooth radial gradient under the streets: an image laid on the map around home.
  useEffect(() => {
    if (!map) return
    const glow = home && rings?.length ? zoneGlow(home, rings) : null
    const src = map.getSource('rings') as maplibregl.ImageSource | undefined
    if (!glow) {
      if (map.getLayer('rings')) map.setLayoutProperty('rings', 'visibility', 'none')
      return
    }
    if (src) src.updateImage(glow)
    else {
      map.addSource('rings', { type: 'image', ...glow })
      map.addLayer({ id: 'rings', type: 'raster', source: 'rings', paint: { 'raster-fade-duration': 0 } }, 'faces')
    }
    map.setLayoutProperty('rings', 'visibility', 'visible')
  }, [map, home, rings])

  useEffect(() => {
    ;(map?.getSource('route') as maplibregl.GeoJSONSource | undefined)?.setData(route)
    // Fit the leg to drive now when there is one, else the whole route.
    const legs = route.features.filter((f) => f.properties?.kind === 'leg')
    const coords = (legs.length ? legs : route.features).flatMap((f) => f.geometry.coordinates)
    if (!map || coords.length < 2 || follow || held) return
    const bounds = coords.reduce(
      (b, c) => b.extend(c as [number, number]),
      new maplibregl.LngLatBounds(coords[0] as [number, number], coords[0] as [number, number]),
    )
    map.fitBounds(bounds, { padding: { top: 70, bottom: bottomInset + 20, left: 30, right: 30 }, maxZoom: 17 })
    // follow takes over the camera while driving; see below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, route, bottomInset, held])

  // Following the drive. A pan or zoom by hand pauses it until Recenter (or 20 s).
  const [pausedAt, setPausedAt] = useState(0)
  const [pausedFor, setPausedFor] = useState(followKey)
  if (pausedFor !== followKey) {
    setPausedFor(followKey)
    setPausedAt(0)
  }
  useEffect(() => {
    if (!map) return
    const pause = (e: { originalEvent?: unknown }) => e.originalEvent && setPausedAt(Date.now())
    map.on('dragstart', pause)
    map.on('zoomstart', pause)
    map.on('rotatestart', pause)
    return () => {
      map.off('dragstart', pause)
      map.off('zoomstart', pause)
      map.off('rotatestart', pause)
    }
  }, [map])
  useEffect(() => {
    if (!pausedAt) return
    const id = setTimeout(() => setPausedAt(0), 20_000)
    return () => clearTimeout(id)
  }, [pausedAt])
  useEffect(() => {
    if (!map || held || still) return
    if (!follow) {
      if (map.getBearing() !== 0) map.easeTo({ bearing: 0, duration: 400 })
      return
    }
    if (pausedAt || !follow.points.length) return
    const pts = follow.points
    const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]))
    const cam = map.cameraForBounds(bounds, {
      bearing: follow.bearing,
      padding: { top: 60, bottom: bottomInset + 40, left: 40, right: 40 },
      maxZoom: 17.5,
    })
    // A single point (or a fit that fails) has no size to fit: center on it instead.
    const c = cam?.center ? maplibregl.LngLat.convert(cam.center) : null
    if (cam && c && Number.isFinite(c.lng) && Number.isFinite(c.lat) && Number.isFinite(cam.zoom ?? NaN))
      map.easeTo({ ...cam, bearing: follow.bearing, pitch: 0, duration: 800 })
    else map.easeTo({ center: pts[0], zoom: 17, bearing: follow.bearing, pitch: 0, duration: 800 })
  }, [map, follow, bottomInset, pausedAt, held, still])

  const frameKey = frame?.map((p) => p.join(',')).join(' ') ?? ''
  useEffect(() => {
    if (!map || !frameKey || route.features.length || held) return
    const pts = frameKey.split(' ').map((p) => p.split(',').map(Number) as LngLat)
    const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]))
    // Markers are ~34 px; pad so neither sits under the header or the bottom card.
    map.fitBounds(bounds, { padding: { top: 90, bottom: bottomInset + 50, left: 50, right: 50 }, maxZoom: 15.5 })
  }, [map, frameKey, bottomInset, route, held])

  const focusKey = focus?.join(',') ?? ''
  useEffect(() => {
    if (!map || !focusKey || held) return
    const center = focusKey.split(',').map(Number) as LngLat
    // Shift up by half the sheet so the point lands in the middle of the map you can see.
    map.easeTo({ center, zoom: Math.max(map.getZoom(), focusZoom), offset: [0, -bottomInset / 2], duration: 700 })
    // bottomInset changing on its own shouldn't fly the map again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusKey])

  const homeMarker = useMarker(map, home, 'marker-home', HOME_ICON)
  useMarker(map, start, 'marker-start', null)
  const approachKey = approach?.map((p) => p.join(',')).join(' ') ?? ''
  useEffect(() => {
    const pts = approachKey ? approachKey.split(' ').map((p) => p.split(',').map(Number)) : []
    ;(map?.getSource('approach') as maplibregl.GeoJSONSource | undefined)?.setData(
      pts.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } } : EMPTY,
    )
  }, [map, approachKey])
  useMarker(map, car, carActive ? 'marker-car active' : 'marker-car', CAR_ICON)
  const meMarker = useMarker(map, me, 'marker-me', ME_ICON)
  useEffect(() => {
    meMarker.current?.setRotationAlignment('map').setRotation(meHeading ?? 0)
  }, [meMarker, me, meHeading])
  useMarker(map, dest, 'marker-dest', PIN_ICON)
  useMarker(map, lastSeen, 'marker-seen', SEEN_ICON)

  // Home on the car's own block would sit under the car (or the route's start): draw it just clear of it, in its true
  // direction, as the parked card's map does. Kept in step with the camera, since how close they look depends on zoom.
  useEffect(() => {
    const hm = homeMarker.current
    if (!map || !hm || !home) return
    const others = [car, me].filter((q): q is LngLat => !!q)
    const place = () => {
      const h = map.project(home)
      let off: [number, number] = [0, 0]
      for (const q of others) {
        const p = map.project(q)
        const d = Math.hypot(h.x - p.x, h.y - p.y)
        if (d >= HOME_APART) continue
        const [ux, uy] = d > 0.5 ? [(h.x - p.x) / d, (h.y - p.y) / d] : [0, -1]
        off = [p.x + ux * HOME_APART - h.x, p.y + uy * HOME_APART - h.y]
      }
      hm.setOffset(off)
    }
    place()
    map.on('move', place)
    return () => {
      map.off('move', place)
      hm.setOffset([0, 0])
    }
  }, [map, homeMarker, home, car, me])

  return (
    <>
      <div ref={container} className="map" />
      {follow && pausedAt > 0 && (
        <button className="recenter" style={{ bottom: bottomInset + 16 }} onClick={() => setPausedAt(0)}>
          Recenter
        </button>
      )}
    </>
  )
}

/**
 * Arrows sit on the route line, which is offset to the right of travel: in the icon's frame +y is to the right,
 * and icon-offset is scaled by icon-size, so these give 1.5 px at z14 and 4 px at z17.
 */
const ARROW_OFFSET: maplibregl.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14,
  ['literal', [0, 2.5]],
  17,
  ['literal', [0, 4]],
]

const HOME_ICON = <House size={18} strokeWidth={2.4} />
const CAR_ICON = <Car size={20} strokeWidth={2.4} />
/** Fewest pixels between home's center and the car's (or the route start's): 36–44 px circles, with a sliver between. */
const HOME_APART = 44
const PIN_ICON = <MapPin size={18} strokeWidth={2.4} />
const SEEN_ICON = <Smartphone size={17} strokeWidth={2.4} />
/** A car seen from above, nose up, so turning the marker points it where you're driving. */
const ME_ICON = (
  <svg width="18" height="26" viewBox="0 0 18 26" aria-hidden>
    <rect x="1" y="1" width="16" height="24" rx="6" fill={INK.black} />
    <path d="M4 8.5 Q9 5.5 14 8.5 L13 11 Q9 9.6 5 11 Z" fill={BRAND.yellow} />
    <path d="M5 19 Q9 20.2 13 19 L13.5 21.5 Q9 23 4.5 21.5 Z" fill={BRAND.yellow} opacity="0.7" />
  </svg>
)

/** A map marker with an icon rendered into it once. */
function useMarker(map: maplibregl.Map | null, at: LngLat | null | undefined, className: string, glyph: ReactNode) {
  const marker = useRef<maplibregl.Marker | null>(null)
  const root = useRef<Root | null>(null)
  useEffect(() => {
    if (!map) return
    if (!at) {
      marker.current?.remove()
      marker.current = null
      const r = root.current
      root.current = null
      if (r) queueMicrotask(() => r.unmount())
      return
    }
    if (!marker.current) {
      const el = document.createElement('div')
      el.className = `marker ${className}`
      if (glyph) {
        root.current = createRoot(el)
        root.current.render(glyph)
      }
      marker.current = new maplibregl.Marker({ element: el }).setLngLat(at).addTo(map)
    } else {
      marker.current.setLngLat(at)
      // Swap only our classes: assigning className would wipe MapLibre's own (position, anchor), dropping the
      // marker under the route canvas.
      const el = marker.current.getElement()
      const ours = (c: string) => c === 'marker' || !c.startsWith('maplibregl-')
      el.classList.remove(...[...el.classList].filter(ours))
      el.classList.add('marker', ...className.split(/\s+/).filter(Boolean))
    }
  }, [map, at, className, glyph])
  useEffect(
    () => () => {
      marker.current?.remove()
    },
    [],
  )
  return marker
}

/** A black chevron pointing along +x, drawn at 2x for the route's direction arrows. */
function chevron(): ImageData {
  const size = 24
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.strokeStyle = INK.black
  g.lineWidth = 3.5
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(8, 5)
  g.lineTo(16, 12)
  g.lineTo(8, 19)
  g.stroke()
  return g.getImageData(0, 0, size, size)
}
