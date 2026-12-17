import type { FeatureCollection, LineString } from 'geojson'
import * as maplibregl from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'

// MapLibre locates its worker with a computed URL Vite can't see; bundle it explicitly and point MapLibre at it.
maplibregl.setWorkerUrl(maplibreWorkerUrl)

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'
const EMPTY: FeatureCollection<LineString> = { type: 'FeatureCollection', features: [] }

/** A numbered badge on the map for a route stop, matching its number in the list. */
export type StopPin = { id: string; n: number; at: LngLat; color: string }

type Props = {
  faces?: FeatureCollection<LineString>
  route?: FeatureCollection<LineString>
  stops?: StopPin[]
  /** Space the bottom sheet covers, so fitting the route keeps it visible. */
  bottomInset?: number
  home?: LngLat | null
  car?: LngLat | null
  onMapClick?: (p: LngLat) => void
  onFaceClick?: (faceId: string, p: LngLat) => void
}

export function MapView({
  faces = EMPTY,
  route = EMPTY,
  stops,
  bottomInset = 0,
  home,
  car,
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
      // The route is offset a little to the right of travel, so a street driven both ways shows two lines; it fades
      // from light (start) to violet (end) so overlapping passes can be told apart, with arrows for direction.
      const routeOffset: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14, 1.5, 17, 4]
      m.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#020617',
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 17, 8],
          'line-offset': routeOffset,
          'line-opacity': 0.9,
        },
      })
      m.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 2, 17, 4.5],
          'line-offset': routeOffset,
          'line-gradient': [
            'interpolate',
            ['linear'],
            ['line-progress'],
            0,
            '#e0f2fe',
            0.35,
            '#38bdf8',
            0.7,
            '#6366f1',
            1,
            '#a855f7',
          ],
        },
      })
      m.addLayer({
        id: 'route-arrows',
        type: 'symbol',
        source: 'route',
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
    const coords = route.features.flatMap((f) => f.geometry.coordinates)
    if (!map || coords.length < 2) return
    const bounds = coords.reduce(
      (b, c) => b.extend(c as [number, number]),
      new maplibregl.LngLatBounds(coords[0] as [number, number], coords[0] as [number, number]),
    )
    map.fitBounds(bounds, { padding: { top: 70, bottom: bottomInset + 20, left: 30, right: 30 }, maxZoom: 16.5 })
  }, [map, route, bottomInset])

  useStopPins(map, stops, (id, at) => handlers.current.onFaceClick?.(id, at))

  useMarker(map, home, 'marker-home', '⌂')
  useMarker(map, car, 'marker-car', '🚗')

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
    } else marker.current.setLngLat(at)
  }, [map, at, className, glyph])
  useEffect(
    () => () => {
      marker.current?.remove()
    },
    [],
  )
}

function useStopPins(
  map: maplibregl.Map | null,
  stops: StopPin[] | undefined,
  onClick: (id: string, at: LngLat) => void,
) {
  const click = useRef(onClick)
  useEffect(() => {
    click.current = onClick
  })
  useEffect(() => {
    if (!map || !stops?.length) return
    const markers = stops.map((s) => {
      const el = document.createElement('button')
      el.className = 'stop-pin'
      el.style.background = s.color
      el.textContent = String(s.n)
      el.setAttribute('aria-label', `Stop ${s.n}`)
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        click.current(s.id, s.at)
      })
      return new maplibregl.Marker({ element: el }).setLngLat(s.at).addTo(map)
    })
    return () => markers.forEach((mk) => mk.remove())
  }, [map, stops])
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
