import type { FeatureCollection, LineString } from 'geojson'
import * as maplibregl from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'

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
  /** Points to keep in view when there's no route, e.g. home and the parked car. */
  frame?: LngLat[]
  /** Highlight the car (the parked-car card is showing). */
  carActive?: boolean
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
  frame,
  carActive,
  onMapClick,
  onFaceClick,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const initialCenter = useRef(home)
  const handlers = useRef({ onMapClick, onFaceClick })
  useEffect(() => {
    handlers.current = { onMapClick, onFaceClick }
  })

  useEffect(() => {
    if (!container.current) return
    const m = new maplibregl.Map({
      container: container.current,
      style: STYLE_URL,
      center: initialCenter.current ?? PARK_SLOPE_CENTER,
      zoom: initialCenter.current ? 15.5 : 14.3,
      attributionControl: { compact: true },
    })
    if (import.meta.env.DEV) (window as unknown as { __map: maplibregl.Map }).__map = m
    m.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true }), 'bottom-right')
    m.on('load', () => {
      m.addSource('faces', { type: 'geojson', data: EMPTY })
      m.addSource('route', { type: 'geojson', data: EMPTY, lineMetrics: true })
      m.addImage('chevron', chevron(), { pixelRatio: 2 })
      m.addLayer({
        id: 'faces',
        type: 'line',
        source: 'faces',
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-opacity': ['get', 'opacity'],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            14,
            ['*', ['get', 'width'], 1.5],
            17,
            ['*', ['get', 'width'], 4],
          ],
          'line-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            14,
            ['*', ['get', 'offset'], 2],
            17,
            ['*', ['get', 'offset'], 7],
          ],
        },
      })
      // The leg to drive now (bright, with arrows), the next few legs fading out, and the part already driven (gray).
      // Offset a little to
      // the right of travel, so a street driven both ways shows two lines.
      const routeOffset: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14, 1.5, 17, 4]
      const isLeg: maplibregl.ExpressionSpecification = ['==', ['get', 'kind'], 'leg']
      m.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        filter: isLeg,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#020617',
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 6, 17, 11],
          'line-offset': routeOffset,
        },
      })
      m.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['match', ['get', 'kind'], 'done', '#64748b', '#38bdf8'],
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
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      })
      setMap(m)
    })
    m.on('click', (e) => {
      const hit = m.getLayer('faces')
        ? m.queryRenderedFeatures(
            [
              [e.point.x - 8, e.point.y - 8],
              [e.point.x + 8, e.point.y + 8],
            ],
            { layers: ['faces'] },
          )[0]
        : undefined
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat]
      if (hit && handlers.current.onFaceClick) handlers.current.onFaceClick(String(hit.properties.id), p)
      else handlers.current.onMapClick?.(p)
    })
    return () => m.remove()
  }, [])

  useEffect(() => {
    ;(map?.getSource('faces') as maplibregl.GeoJSONSource | undefined)?.setData(faces)
  }, [map, faces])

  useEffect(() => {
    ;(map?.getSource('route') as maplibregl.GeoJSONSource | undefined)?.setData(route)
    // Fit the leg to drive now when there is one, else the whole route.
    const legs = route.features.filter((f) => f.properties?.kind === 'leg')
    const coords = (legs.length ? legs : route.features).flatMap((f) => f.geometry.coordinates)
    if (!map || coords.length < 2) return
    const bounds = coords.reduce(
      (b, c) => b.extend(c as [number, number]),
      new maplibregl.LngLatBounds(coords[0] as [number, number], coords[0] as [number, number]),
    )
    map.fitBounds(bounds, { padding: { top: 70, bottom: bottomInset + 20, left: 30, right: 30 }, maxZoom: 17 })
  }, [map, route, bottomInset])

  const frameKey = frame?.map((p) => p.join(',')).join(' ') ?? ''
  useEffect(() => {
    if (!map || !frameKey || route.features.length) return
    const pts = frameKey.split(' ').map((p) => p.split(',').map(Number) as LngLat)
    const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]))
    // Markers are ~34 px; pad so neither sits under the header or the bottom card.
    map.fitBounds(bounds, { padding: { top: 90, bottom: bottomInset + 50, left: 50, right: 50 }, maxZoom: 16.5 })
  }, [map, frameKey, bottomInset, route])

  useMarker(map, home, 'marker-home', '⌂')
  useMarker(map, car, carActive ? 'marker-car active' : 'marker-car', '🚗')
  useMarker(map, me, 'marker-me', '')

  return <div ref={container} className="map" />
}

function useMarker(map: maplibregl.Map | null, at: LngLat | null | undefined, className: string, glyph: string) {
  const marker = useRef<maplibregl.Marker | null>(null)
  useEffect(() => {
    if (!map) return
    if (!at) {
      marker.current?.remove()
      marker.current = null
      return
    }
    if (!marker.current) {
      const el = document.createElement('div')
      el.className = `marker ${className}`
      el.textContent = glyph
      marker.current = new maplibregl.Marker({ element: el }).setLngLat(at).addTo(map)
    } else {
      marker.current.setLngLat(at)
      marker.current.getElement().className = `marker ${className}`
    }
  }, [map, at, className, glyph])
  useEffect(
    () => () => {
      marker.current?.remove()
    },
    [],
  )
}

/** A white chevron pointing along +x, drawn at 2x for the route's direction arrows. */
function chevron(): ImageData {
  const size = 24
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.strokeStyle = '#ffffff'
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
