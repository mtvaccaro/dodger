import type * as maplibregl from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import type { Zone, ZoneLimits } from '../engine/zones.ts'
import { glowRadius, glowStops, MAX_ZONE_MIN, minutesForRadius, rgba, zoneRings } from './zoneRings.ts'

type Ring = Exclude<Zone, 'out'>
const RINGS: Ring[] = ['green', 'yellow', 'red']
/** Where each ring's handle sits, in degrees clockwise from east: spread out so they never overlap. */
const HANDLE_ANGLE: Record<Ring, number> = { green: -20, yellow: -50, red: -80 }
/** How close to a ring's edge a finger has to land to grab it. */
const GRAB_PX = 28
const LABEL: Record<Ring, string> = { green: 'Green', yellow: 'Yellow', red: 'Red' }

type Props = {
  map: maplibregl.Map
  home: LngLat
  zones: ZoneLimits
  /** Reach of each walk time from home, in meters (see reachTable). */
  table: number[]
  onChange: (z: ZoneLimits) => void
  /** Just draw the rings and their minutes: the map stays free (taps move home), and nothing can be dragged. */
  readOnly?: boolean
}

/**
 * The walk zones as a glow around home that you size by hand: drag a ring's handle, or pinch near a ring, and its walk
 * time follows. The map holds still meanwhile, so every gesture goes to the rings.
 */
export function ZoneEditor({ map, home, zones, table, onChange, readOnly = false }: Props) {
  const [, redraw] = useState(0)
  const [active, setActive] = useState<Ring | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ ring: Ring; d0: number; r0: number } | null>(null)
  const dragging = useRef(false)
  const latest = useRef({ zones, onChange })
  useEffect(() => {
    latest.current = { zones, onChange }
  })

  // Hold the map still and frame the rings while editing; give it back after.
  useEffect(() => {
    const onMove = () => redraw((n) => n + 1)
    if (readOnly) {
      map.on('move', onMove)
      return () => {
        map.off('move', onMove)
      }
    }
    const handlers = [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.doubleClickZoom, map.boxZoom]
    for (const h of handlers) h.disable()
    const outer = table[Math.min(MAX_ZONE_MIN, latest.current.zones.red + 4)]
    const dLat = outer / 110_540
    const dLng = outer / (111_320 * Math.cos((home[1] * Math.PI) / 180))
    map.fitBounds(
      [
        [home[0] - dLng, home[1] - dLat],
        [home[0] + dLng, home[1] + dLat],
      ],
      {
        padding: { top: 40, left: 20, right: 20, bottom: map.getContainer().clientHeight * 0.45 },
        duration: 500,
        bearing: 0,
      },
    )
    map.on('move', onMove)
    return () => {
      map.off('move', onMove)
      for (const h of handlers) h.enable()
    }
  }, [map, home, table, readOnly])

  const c = map.project(home)
  const pxPerM = (512 * 2 ** map.getZoom()) / (40_075_016.686 * Math.cos((home[1] * Math.PI) / 180))
  const rings = zoneRings(table, zones)
  const radiusPx = (z: Ring) => (table[zones[z]] ?? 0) * pxPerM

  /** Set one ring to a radius (px), as whole minutes, keeping green < yellow < red. */
  const setRing = (ring: Ring, px: number) => {
    const z = latest.current.zones
    const lo = ring === 'green' ? 2 : ring === 'yellow' ? z.green + 1 : z.yellow + 1
    const hi = ring === 'green' ? z.yellow - 1 : ring === 'yellow' ? z.red - 1 : MAX_ZONE_MIN
    const m = Math.min(hi, Math.max(lo, minutesForRadius(table, px / pxPerM)))
    if (m !== z[ring]) latest.current.onChange({ ...z, [ring]: m })
  }
  const distFromHome = (p: { x: number; y: number }) => Math.hypot(p.x - c.x, p.y - c.y)
  /** The ring whose edge is nearest a distance from home. */
  const nearestRing = (d: number) =>
    RINGS.reduce((a, b) => (Math.abs(radiusPx(b) - d) < Math.abs(radiusPx(a) - d) ? b : a))
  const local = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const down = (e: React.PointerEvent, ring?: Ring) => {
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, local(e))
    if (ring) setActive(ring)
    // One finger near a ring's edge grabs that ring, handle or not.
    if (!ring && pointers.current.size === 1) {
      const d = distFromHome(local(e))
      const near = nearestRing(d)
      if (Math.abs(radiusPx(near) - d) < GRAB_PX) {
        setActive(near)
        dragging.current = true
      }
    }
    if (pointers.current.size === 2) {
      dragging.current = false
      const [a, b] = [...pointers.current.values()]
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      // Pinch resizes the ring nearest the middle of your two fingers.
      const r = nearestRing(distFromHome(mid))
      setActive(r)
      pinch.current = { ring: r, d0: Math.hypot(a.x - b.x, a.y - b.y), r0: radiusPx(r) }
    }
  }
  const move = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, local(e))
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const p = pinch.current
      setRing(p.ring, p.r0 * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, p.d0)))
    } else if (pointers.current.size === 1 && active && dragging.current) setRing(active, distFromHome(local(e)))
  }
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (!pointers.current.size) dragging.current = false
  }
  // Mouse wheel or trackpad over the map: grow or shrink the ring nearest the pointer.
  const wheel = (e: React.WheelEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect()
    const ring = active ?? nearestRing(distFromHome({ x: e.clientX - r.left, y: e.clientY - r.top }))
    setActive(ring)
    const z = latest.current.zones
    setRing(ring, (table[z[ring] + (e.deltaY < 0 ? 1 : -1)] ?? radiusPx(ring) / pxPerM) * pxPerM)
  }

  const R = glowRadius(rings) * pxPerM
  if (readOnly)
    return (
      <svg className="zone-editor read-only" aria-hidden>
        <defs>
          <radialGradient id="zone-glow-ro" gradientUnits="userSpaceOnUse" cx={c.x} cy={c.y} r={R}>
            {glowStops(rings).map((st, i) => (
              <stop key={i} offset={st.at} stopColor={rgba(st.color, 1)} stopOpacity={Math.min(1, st.opacity * 1.6)} />
            ))}
          </radialGradient>
        </defs>
        <circle cx={c.x} cy={c.y} r={R} fill="url(#zone-glow-ro)" />
        {RINGS.map((z) => {
          const a = (HANDLE_ANGLE[z] * Math.PI) / 180
          const x = c.x + radiusPx(z) * Math.cos(a)
          const y = c.y + radiusPx(z) * Math.sin(a)
          return (
            <g key={z} className={`zone-handle ${z}`}>
              <circle cx={c.x} cy={c.y} r={radiusPx(z)} className={`zone-edge ${z}`} />
              <text x={x + 6} y={y - 6}>
                {zones[z]} min
              </text>
            </g>
          )
        })}
      </svg>
    )
  return (
    <svg
      className="zone-editor"
      onPointerDown={(e) => down(e)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={wheel}
      role="group"
      aria-label="Walk zones: drag a handle or pinch to resize"
    >
      <defs>
        <radialGradient id="zone-glow" gradientUnits="userSpaceOnUse" cx={c.x} cy={c.y} r={R}>
          {glowStops(rings).map((st, i) => (
            <stop key={i} offset={st.at} stopColor={rgba(st.color, 1)} stopOpacity={Math.min(1, st.opacity * 1.6)} />
          ))}
        </radialGradient>
      </defs>
      <circle cx={c.x} cy={c.y} r={R} fill="url(#zone-glow)" />
      {RINGS.map((z) => (
        <circle key={z} cx={c.x} cy={c.y} r={radiusPx(z)} className={`zone-edge ${z}${active === z ? ' on' : ''}`} />
      ))}
      {RINGS.map((z) => {
        const a = (HANDLE_ANGLE[z] * Math.PI) / 180
        const x = c.x + radiusPx(z) * Math.cos(a)
        const y = c.y + radiusPx(z) * Math.sin(a)
        return (
          <g
            key={z}
            className={`zone-handle ${z}${active === z ? ' on' : ''}`}
            onPointerDown={(e) => {
              e.stopPropagation()
              dragging.current = true
              down(e, z)
            }}
            role="slider"
            aria-label={`${LABEL[z]} walk`}
            aria-valuenow={zones[z]}
            aria-valuetext={`${zones[z]} minutes`}
            tabIndex={0}
            onKeyDown={(e) => {
              const step =
                e.key === 'ArrowRight' || e.key === 'ArrowUp'
                  ? 1
                  : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                    ? -1
                    : 0
              if (step) setRing(z, (table[zones[z] + step] ?? 0) * pxPerM)
            }}
          >
            <circle cx={x} cy={y} r={22} className="hit" />
            <circle cx={x} cy={y} r={9} className="dot" />
            <text x={x + 14} y={y - 12}>
              {zones[z]} min
            </text>
          </g>
        )
      })}
    </svg>
  )
}
