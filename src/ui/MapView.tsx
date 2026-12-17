import * as maplibregl from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import { PARK_SLOPE_CENTER } from '../engine/geo.ts'
import { blockFaceGeoJSON, loadDataset } from './dataset.ts'

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'

export function MapView() {
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!container.current) return
    const map = new maplibregl.Map({
      container: container.current,
      style: STYLE_URL,
      center: PARK_SLOPE_CENTER,
      zoom: 14.5,
      attributionControl: { compact: true },
    })
    if (import.meta.env.DEV) (window as unknown as { __map: maplibregl.Map }).__map = map
    map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true }), 'bottom-right')

    map.on('load', async () => {
      const ds = await loadDataset()
      map.addSource('faces', { type: 'geojson', data: blockFaceGeoJSON(ds) })
      map.addLayer({
        id: 'faces',
        type: 'line',
        source: 'faces',
        paint: {
          'line-color': ['match', ['get', 'status'], 'viable', '#22c55e', 'disqualified', '#ef4444', '#6b7280'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.5, 17, 4],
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
      map.on('click', 'faces', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        new maplibregl.Popup()
          .setLngLat(e.lngLat)
          .setHTML(
            `<b>${p.name}</b><br>${p.from} → ${p.to} (${p.side})<br>${p.status}${p.reason ? `: ${p.reason}` : ''}<br>usable ${p.usableM} m, ${p.signs} signs`,
          )
          .addTo(map)
      })
    })
    return () => map.remove()
  }, [])

  return <div ref={container} className="map" />
}
