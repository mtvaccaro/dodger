import type { FeatureCollection, LineString } from 'geojson'
import { useMemo, useState } from 'react'
import type { Route, RouteStop } from '../engine/router.ts'
import { usePrefs } from '../store/prefs.ts'
import { MUTED, ZONE_COLOR } from './colors.ts'
import { blockFaceGeoJSON } from './dataset.ts'
import { fmtRunway, fmtTime, fmtWalk, fmtWhen } from './format.ts'
import { MapView } from './MapView.tsx'
import { currentPosition, plan, type RouteMode } from './planner.ts'
import { useDataset, useWalkZones } from './useDataset.ts'

const BUCKET_STYLE = [
  { width: 2.4, opacity: 1 },
  { width: 1.6, opacity: 0.85 },
  { width: 1.1, opacity: 0.55 },
]

export function Home() {
  const prefs = usePrefs()
  const ds = useDataset()
  const walk = useWalkZones(ds, prefs.home, prefs.zones)
  const [selected, setSelected] = useState<string | null>(null)
  const [mode, setMode] = useState<RouteMode>('max')
  const [target, setTarget] = useState('')
  const [route, setRoute] = useState<Route | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const byId = useMemo(() => new Map(ds?.blockFaces.map((b) => [b.id, b]) ?? []), [ds])
  const stopById = useMemo(() => new Map(route?.stops.map((s) => [s.faceId, s]) ?? []), [route])

  const faces = useMemo(() => {
    if (!ds || !walk) return undefined
    return blockFaceGeoJSON(ds, (id) => {
      const w = walk.get(id)!
      const b = byId.get(id)!
      if (w.zone === 'out' || (w.zone === 'red' && !prefs.expandRed)) return null
      if (b.disqualified) return b.disqualified === 'noData' ? null : { color: MUTED, opacity: 0.5 }
      if (route) {
        const s = stopById.get(id)
        if (!s) return { color: MUTED, opacity: 0.35 }
        const st = BUCKET_STYLE[Math.min(s.bucket - 1, 2)]
        return { color: ZONE_COLOR[s.zone], width: id === selected ? 3 : st.width, opacity: st.opacity }
      }
      return { color: ZONE_COLOR[w.zone], width: id === selected ? 2.4 : 1 }
    })
  }, [ds, walk, byId, prefs.expandRed, route, stopById, selected])

  const routeLine = useMemo<FeatureCollection<LineString> | undefined>(
    () =>
      route && route.polyline.length > 1
        ? {
            type: 'FeatureCollection',
            features: [
              { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.polyline } },
            ],
          }
        : undefined,
    [route],
  )

  const findParking = async () => {
    setBusy(true)
    setError(null)
    try {
      const start = (await currentPosition()) ?? prefs.home!
      const t = mode === 'target' && target ? new Date(target) : null
      setRoute(await plan(prefs, { start, startAt: new Date(), mode, target: t }))
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  const face = selected ? byId.get(selected) : null
  const stop = selected ? stopById.get(selected) : null
  const info = selected ? walk?.get(selected) : null

  return (
    <div className="app">
      <MapView
        home={prefs.home}
        faces={faces}
        route={routeLine}
        onFaceClick={setSelected}
        onMapClick={() => setSelected(null)}
      />
      <div className="topbar">
        <span>Dodger</span>
        <button className="ghost" onClick={() => prefs.set({ onboarded: false })} aria-label="Settings">
          ⚙︎
        </button>
      </div>
      <div className="sheet">
        {face && info ? (
          <>
            <h2>{face.name}</h2>
            <p className="hint">
              {face.from} → {face.to} · {face.side === 'L' ? 'left' : 'right'} curb · {fmtWalk(info.minutes)}
            </p>
            {stop && <StopDetail stop={stop} />}
            {face.disqualified && <p className="warn">Not offered: {face.disqualified}</p>}
            <button onClick={() => setSelected(null)}>Back</button>
          </>
        ) : route ? (
          <RouteSheet route={route} byId={byId} onPick={setSelected} onClear={() => setRoute(null)} />
        ) : (
          <>
            <div className="segmented" role="radiogroup" aria-label="Route mode">
              {(
                [
                  ['max', 'Max runway'],
                  ['quick', '≥ 24 h'],
                  ['target', 'Move by…'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={mode === m}
                  className={mode === m ? 'on' : ''}
                  onClick={() => setMode(m)}
                >
                  {label}
                </button>
              ))}
            </div>
            {mode === 'target' && (
              <label className="field">
                Move-by time
                <input type="datetime-local" value={target} onChange={(e) => setTarget(e.target.value)} />
              </label>
            )}
            <button
              className="primary big"
              disabled={busy || !ds || (mode === 'target' && !target)}
              onClick={findParking}
            >
              {busy ? 'Planning…' : 'Find parking'}
            </button>
            {error && <p className="warn">{error}</p>}
            <button className={prefs.expandRed ? 'on' : ''} onClick={() => prefs.set({ expandRed: !prefs.expandRed })}>
              {prefs.expandRed ? 'Hide Desperation Zone' : 'Expand to Desperation Zone'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function StopDetail({ stop }: { stop: RouteStop }) {
  return (
    <>
      {stop.justSweptUntil && (
        <p className="badge swept">Just Swept — stay in car until {fmtTime(stop.justSweptUntil)}</p>
      )}
      <p>
        Next ticket <b>{fmtWhen(stop.nextTicket)}</b> · runway {fmtRunway(stop.runwayHours)}
      </p>
    </>
  )
}

function RouteSheet(props: {
  route: Route
  byId: Map<string, { name: string; from: string; to: string }>
  onPick: (id: string) => void
  onClear: () => void
}) {
  const { route } = props
  const top = route.buckets[0]
  const topCount = route.stops.filter((s) => s.bucket === 1).length
  return (
    <>
      <div className="row-between">
        <h2>{top ? top.label : 'No legal spots found'}</h2>
        <button className="ghost small" onClick={props.onClear}>
          Clear
        </button>
      </div>
      <p className="hint">
        {topCount} best block-faces · {(route.totalM / 1000).toFixed(1)} km sweep · listed best first, in driving order
      </p>
      <ol className="stops">
        {[...route.stops]
          .sort((a, b) => a.bucket - b.bucket || a.atM - b.atM)
          .slice(0, 40)
          .map((s) => {
            const f = props.byId.get(s.faceId)!
            return (
              <li key={s.faceId} onClick={() => props.onPick(s.faceId)}>
                <span className="pill" style={{ background: ZONE_COLOR[s.zone] }}>
                  B{s.bucket}
                </span>
                <span className="stop-main">
                  {f.name}
                  <small>
                    {f.from} → {f.to} · {fmtWalk(s.walkMinutes)}
                  </small>
                  {s.justSweptUntil && (
                    <small className="swept">Just Swept — stay in car until {fmtTime(s.justSweptUntil)}</small>
                  )}
                </span>
                <span className="stop-when">{fmtRunway(s.runwayHours)}</span>
              </li>
            )
          })}
      </ol>
    </>
  )
}
