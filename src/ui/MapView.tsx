import * as maplibregl from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import { PARK_SLOPE_CENTER } from '../engine/geo.ts'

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
    map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true }), 'bottom-right')
    return () => map.remove()
  }, [])

  return <div ref={container} className="map" />
}
