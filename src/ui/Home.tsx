import type { FeatureCollection, LineString } from 'geojson'
import { useEffect, useMemo, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import type { Route, RouteStop } from '../engine/router.ts'
import { nearestFace } from '../engine/snap.ts'
import { loadPrebaked, useParking } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { MUTED, ZONE_COLOR } from './colors.ts'
import { blockFaceGeoJSON } from './dataset.ts'
import { fmtRunway, fmtTime, fmtWalk, fmtWhen } from './format.ts'
import { MapView } from './MapView.tsx'
import { ParkedCard } from './ParkedCard.tsx'
import { ParkFlow } from './ParkFlow.tsx'
import { StatsSheet, StreakChip } from './StatsSheet.tsx'
import { currentPosition, plan, type RouteMode } from './planner.ts'
import { useAutoPark } from './useAutoPark.ts'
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
  const car = useParking((s) => s.car)
  const [parking, setParking] = useState<{ point: LngLat | null; faceId: string | null; locating: boolean } | null>(
    null,
  )
  const auto = useAutoPark(!car && !parking)
  const [showStats, setShowStats] = useState(false)

  // Opening a reminder link (?route=A or ?route=B) shows the route pre-baked when the car was parked.
  const openPrebaked = async (which: 'A' | 'B') => {
    const pre = await loadPrebaked()
    const current = useParking.getState().car
    if (pre && current && pre.carId === current.id) setRoute(pre[which])
    else setError('No saved route for this car yet.')
  }
  const [linkedRoute] = useState<'A' | 'B' | null>(() => {
    const which = new URLSearchParams(location.search).get('route')
    return which === 'A' || which === 'B' ? which : null
  })
  useEffect(() => {
    if (!linkedRoute) return
    // Wait for the parking store to load from IndexedDB before matching the route to the car.
    const go = () => {
      history.replaceState(null, '', location.pathname)
      void openPrebaked(linkedRoute)
    }
    if (useParking.persist.hasHydrated()) go()
    else return useParking.persist.onFinishHydration(go)
    // openPrebaked only reads stores; run once per link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedRoute])

  const startParking = async (at?: LngLat) => {
    setParking({ point: null, faceId: null, locating: !at })
    const p = at ?? (await currentPosition())
    const hit = p && ds ? nearestFace(ds, p) : null
    setParking({ point: hit ? p : null, faceId: hit?.face.id ?? null, locating: false })
  }
  const pickForParking = (p: LngLat, faceId?: string) => {
    const id = faceId ?? (ds ? nearestFace(ds, p)?.face.id : undefined)
    if (id) setParking({ point: p, faceId: id, locating: false })
  }

  const byId = useMemo(() => new Map(ds?.blockFaces.map((b) => [b.id, b]) ?? []), [ds])
  const stopById = useMemo(() => new Map(route?.stops.map((s) => [s.faceId, s]) ?? []), [route])

  const faces = useMemo(() => {
    if (!ds || !walk) return undefined
    return blockFaceGeoJSON(ds, (id) => {
      const w = walk.get(id)!
      const b = byId.get(id)!
      if (parking)
        return id === parking.faceId
          ? { color: '#60a5fa', width: 3 }
          : b.disqualified
            ? null
            : { color: MUTED, opacity: 0.6 }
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
  }, [ds, walk, byId, prefs.expandRed, route, stopById, selected, parking])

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
        car={car?.at}
        faces={faces}
        route={routeLine}
        onFaceClick={(id, p) => (parking ? pickForParking(p, id) : setSelected(id))}
        onMapClick={(p) => (parking ? pickForParking(p) : setSelected(null))}
      />
      {auto.prompt && (
        <div className="prompt">
          <span>Parked here?</span>
          <button onClick={auto.dismiss}>No</button>
          <button
            className="primary"
            onClick={() => {
              const p = auto.prompt!
              auto.dismiss()
              void startParking(p)
            }}
          >
            Yes
          </button>
        </div>
      )}
      <div className="topbar">
        <span>Dodger</span>
        <span>
          <button className="ghost" onClick={() => setShowStats(true)} aria-label="Stats">
            📊
          </button>
          <button className="ghost" onClick={() => prefs.set({ onboarded: false })} aria-label="Settings">
            ⚙︎
          </button>
        </span>
      </div>
      <div className="sheet">
        {showStats ? (
          <StatsSheet onClose={() => setShowStats(false)} />
        ) : parking ? (
          <ParkFlow
            face={parking.faceId ? (byId.get(parking.faceId) ?? null) : null}
            point={parking.point}
            walk={parking.faceId ? walk?.get(parking.faceId) : undefined}
            locating={parking.locating}
            onCancel={() => setParking(null)}
            onDone={() => {
              setParking(null)
              setRoute(null)
            }}
          />
        ) : face && info ? (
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
          <>
            <RouteSheet route={route} byId={byId} onPick={setSelected} onClear={() => setRoute(null)} />
            {!car && (
              <button className="primary big" onClick={() => startParking()}>
                Parked here
              </button>
            )}
          </>
        ) : car ? (
          <ParkedCard car={car} face={byId.get(car.faceId)} onOpenRoute={openPrebaked} />
        ) : (
          <>
            <StreakChip onClick={() => setShowStats(true)} />
            <h2>Find a spot</h2>
            <p className="hint">One drive past the best legal curbs near home. Take the first open one.</p>
            <p className="label">How long should the car stay put?</p>
            <div className="segmented" role="radiogroup" aria-label="How long should the car stay put?">
              {(
                [
                  ['max', 'Longest'],
                  ['quick', '1 day+'],
                  ['target', 'Until…'],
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
            <p className="hint">
              {mode === 'max'
                ? 'Spots that stay legal longest come first.'
                : mode === 'quick'
                  ? 'Only spots legal for at least 24 hours, closest to home first.'
                  : 'Only spots legal until the time you pick, closest to home first.'}
            </p>
            {mode === 'target' && (
              <label className="field">
                Stay until
                <input type="datetime-local" value={target} onChange={(e) => setTarget(e.target.value)} />
              </label>
            )}
            <div className="legend" aria-label="Map colors">
              <span>
                <i style={{ background: ZONE_COLOR.green }} />≤ {prefs.zones.green} min walk
              </span>
              <span>
                <i style={{ background: ZONE_COLOR.yellow }} />≤ {prefs.zones.yellow} min
              </span>
              {prefs.expandRed && (
                <span>
                  <i style={{ background: ZONE_COLOR.red }} />≤ {prefs.zones.red} min
                </span>
              )}
            </div>
            <label className="toggle">
              <input
                type="checkbox"
                checked={prefs.expandRed}
                onChange={(e) => prefs.set({ expandRed: e.target.checked })}
              />
              Also search farther blocks (up to {prefs.zones.red} min walk)
            </label>
            <button
              className="primary big"
              disabled={busy || !ds || (mode === 'target' && !target)}
              onClick={findParking}
            >
              {busy ? 'Planning…' : 'Plan my drive'}
            </button>
            {error && <p className="warn">{error}</p>}
            <div className="divider" />
            <p className="label">Already parked?</p>
            <button onClick={() => startParking()}>Save where I parked</button>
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
