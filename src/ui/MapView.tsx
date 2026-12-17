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
  home?: LngLat | null
  car?: LngLat | null
  onMapClick?: (p: LngLat) => void
  onFaceClick?: (faceId: string, p: LngLat) => void
}

export function MapView({ faces = EMPTY, route = EMPTY, home, car, onMapClick, onFaceClick }: Props) {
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
      m.addSource('route', { type: 'geojson', data: EMPTY })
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
      m.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#60a5fa',
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3, 17, 8],
          'line-opacity': 0.85,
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
  }, [map, route])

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
