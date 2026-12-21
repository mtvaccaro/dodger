import { Car, House } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import type { BlockFace, Dataset } from '../engine/types.ts'
import { BRAND, CANVAS_FONT } from './colors.ts'
import { HOME_LABEL_SIZE, LABEL_SIZE, layoutSpotMap } from './spotMap.ts'

/**
 * The parked card's small map: a north-up SVG of the streets around the car with their names, the car's side of the
 * block, and home with the walk there. Drawn from the dataset, so it costs no tiles and works offline; tapping the
 * card opens the full map.
 */
export function SpotMap({
  ds,
  face,
  at,
  home,
  walkText,
  color,
  dashed,
}: {
  ds: Dataset
  face: BlockFace
  at: LngLat
  home: LngLat | null
  /** "8 min walk", or "Home" when the walk isn't known. */
  walkText: string
  color: string
  /** Past the move time: the car's side is drawn dashed. */
  dashed: boolean
}) {
  const ref = useRef<SVGSVGElement>(null)
  // The frame is laid out at the size it's drawn (.spot-map sets the height), so nothing is cropped or stretched.
  const [[w, h], setSize] = useState<[number, number]>([343, 136])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      if (r.width && r.height)
        setSize((s) =>
          s[0] === Math.round(r.width) && s[1] === Math.round(r.height)
            ? s
            : [Math.round(r.width), Math.round(r.height)],
        )
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const map = useMemo(() => layoutSpotMap(ds, face, at, home, w, h, walkText), [ds, face, at, home, w, h, walkText])
  const sw = map.streetWidth
  return (
    <svg ref={ref} className="spot-map" viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {map.streets.map((s, i) => (
        <path
          key={i}
          d={s.d}
          fill="none"
          style={{ stroke: s.major ? 'var(--line)' : 'var(--surface-3)' }}
          strokeWidth={s.major ? sw + 2 : sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      <path
        d={map.curb}
        fill="none"
        stroke={color}
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray={dashed ? '8 9' : undefined}
      />
      <g fontFamily={CANVAS_FONT} textAnchor="middle" dominantBaseline="central">
        {map.labels.map((l) => (
          <text
            key={l.text}
            transform={`translate(${l.x.toFixed(1)} ${l.y.toFixed(1)}) rotate(${l.angle.toFixed(1)})`}
            fontSize={LABEL_SIZE}
            fontWeight={l.major ? 700 : 500}
            style={{ fill: l.major ? 'var(--text)' : 'var(--text-2)', stroke: 'var(--bg)' }}
            strokeWidth={3}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {l.text}
          </text>
        ))}
      </g>
      {map.home && (
        <g transform={`translate(${map.home.at[0].toFixed(1)} ${map.home.at[1].toFixed(1)})`}>
          {map.home.edge != null && (
            // Home is off the map: a pointer on the marker toward it.
            <path
              d="M14 -6 L21 0 L14 6 Z"
              style={{ fill: 'var(--text)' }}
              transform={`rotate(${map.home.edge.toFixed(1)})`}
            />
          )}
          <circle r={12} strokeWidth={2.5} style={{ fill: 'var(--text)', stroke: 'var(--bg)' }} />
          <House x={-7} y={-7} size={14} strokeWidth={2.4} style={{ color: 'var(--bg)' }} />
        </g>
      )}
      {map.homeLabel && (
        <text
          x={map.homeLabel.at[0]}
          y={map.homeLabel.at[1]}
          textAnchor={map.homeLabel.anchor}
          dominantBaseline="central"
          fontFamily={CANVAS_FONT}
          fontSize={HOME_LABEL_SIZE}
          fontWeight={700}
          strokeWidth={3.5}
          style={{ fill: 'var(--text)', stroke: 'var(--bg)' }}
          strokeLinejoin="round"
          paintOrder="stroke"
        >
          {walkText}
        </text>
      )}
      <g transform={`translate(${map.car[0].toFixed(1)} ${map.car[1].toFixed(1)})`}>
        <circle r={14} fill={BRAND.yellow} strokeWidth={2.5} style={{ stroke: 'var(--bg)' }} />
        <Car x={-8} y={-8} size={16} strokeWidth={2.4} style={{ color: 'var(--signal-ink)' }} />
      </g>
    </svg>
  )
}
