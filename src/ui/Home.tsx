import type { BlockFace } from '../engine/types.ts'
import type { FeatureCollection, LineString } from 'geojson'
import { useEffect, useMemo, useRef, useState } from 'react'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import type { Route, RouteStop } from '../engine/router.ts'
import { band } from '../engine/grade.ts'
import { driveSteps, type DriveStep } from '../engine/steps.ts'
import { alongSegment, nearestFace } from '../engine/snap.ts'
import { loadPrebaked, savePrebaked, useParking } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { MUTED, SCORE_COLOR, ZONE_COLOR } from './colors.ts'
import { blockFaceGeoJSON, faceMidpoint } from './dataset.ts'
import { DriveGuide } from './DriveGuide.tsx'
import { fmtRule, fmtRunway, fmtStretchEnd, fmtTime, fmtWalk, fmtWhen } from './format.ts'
import { MapView } from './MapView.tsx'
import { ParkedCard } from './ParkedCard.tsx'
import { postScene } from '../dev/mockGps.ts'
import { ParkFlow } from './ParkFlow.tsx'
import { Sheet } from './Sheet.tsx'
import { StatsSheet, StreakChip } from './StatsSheet.tsx'
import { currentPosition, plan, type RouteMode } from './planner.ts'
import { useAutoPark } from './useAutoPark.ts'
import { useDataset, useWalkZones } from './useDataset.ts'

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
    if (!pre || !current || pre.carId !== current.id) return setError('No saved route for this car yet.')
    if (pre[which].path) return setRoute(pre[which])
    // Saved before drives had step-by-step legs: plan it again from the car, for the same time, and keep that.
    const fresh = await plan(prefs, { start: current.at, startAt: pre.startAt, mode: which === 'A' ? 'max' : 'quick' })
    await savePrebaked({ ...pre, [which]: fresh })
    setRoute(fresh)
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

  const byId = useMemo(() => new Map(ds?.blockFaces.map((b) => [b.id, b]) ?? []), [ds])
  /** `guess`: the block to assume when there's no GPS fix (the guide's current stop). */
  const startParking = async (at?: LngLat, guess?: string) => {
    setParking({ point: null, faceId: null, locating: !at })
    const p = at ?? (await currentPosition())
    const hit = p && ds ? nearestFace(ds, p) : null
    const g = !hit && guess && ds ? byId.get(guess) : undefined
    if (g && ds) setParking({ point: faceMidpoint(ds, g.segment), faceId: g.id, locating: false })
    else setParking({ point: hit ? p : null, faceId: hit?.face.id ?? null, locating: false })
  }
  const pickForParking = (p: LngLat, faceId?: string) => {
    const id = faceId ?? (ds ? nearestFace(ds, p)?.face.id : undefined)
    if (id) setParking({ point: p, faceId: id, locating: false })
  }

  const parkingFace = parking?.faceId ? byId.get(parking.faceId) : null
  const parkingAlongM =
    parkingFace && parking?.point && ds ? alongSegment(ds, parkingFace.segment, parking.point) : undefined
  const stopById = useMemo(() => new Map(route?.stops.map((s) => [s.faceId, s]) ?? []), [route])
  // The drive as stops in driving order; the guide shows one at a time.
  const steps = useMemo(() => (route && ds ? driveSteps(route, ds, prefs.zones) : []), [route, ds, prefs.zones])
  const [guide, setGuide] = useState<{ route: Route; at: number; list: boolean } | null>(null)
  const at = guide && guide.route === route ? Math.min(guide.at, Math.max(0, steps.length - 1)) : 0
  const showList = !!guide && guide.route === route && guide.list
  const setStep = (i: number) => route && setGuide({ route, at: i, list: false })
  const current = steps[at]
  const scoreByFace = useMemo(() => new Map(steps.flatMap((st) => st.sides.map((x) => [x.faceId, x.score]))), [steps])
  // The next few stops fade out with distance; past those, nothing is drawn until you get closer.
  const upcoming = useMemo(() => {
    const m = new Map<string, { score: number; fade: number }>()
    steps.slice(at + 1, at + 1 + FADE.length).forEach((st, i) => {
      for (const x of st.sides) m.set(x.faceId, { score: x.score, fade: FADE[i] })
    })
    return m
  }, [steps, at])
  useFollowDrive(route, steps, at, setStep)
  const [sheetH, setSheetH] = useState(0)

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
        if (current?.stops.some((x) => x.faceId === id)) return { color: '#ffffff', width: 3.2 }
        const ahead = upcoming.get(id)
        if (ahead) return { color: SCORE_COLOR[band(ahead.score)], width: 2, opacity: ahead.fade }
        if (!s) return { color: MUTED, opacity: 0.25 }
        return { color: MUTED, width: id === selected ? 2.4 : 1, opacity: 0.35 }
      }
      return { color: ZONE_COLOR[w.zone], width: id === selected ? 2.4 : 1 }
    })
  }, [ds, walk, byId, prefs.expandRed, route, stopById, selected, parking, current, upcoming])

  // The leg to drive now, bright with arrows; the next few legs fading out; the part already driven, gray.
  // Older saved routes lack legs: show all of it.
  const routeLine = useMemo<FeatureCollection<LineString> | undefined>(() => {
    if (!route || route.polyline.length < 2) return undefined
    const line = (kind: string, coordinates: LngLat[], fade = 1) =>
      coordinates.length > 1
        ? [
            {
              type: 'Feature' as const,
              properties: { kind, fade },
              geometry: { type: 'LineString' as const, coordinates },
            },
          ]
        : []
    if (!current || !route.path) return { type: 'FeatureCollection', features: line('leg', route.polyline) }
    const ahead = steps
      .slice(at + 1, at + 1 + FADE.length)
      .flatMap((st, i) => line('next', sliceLine(route.polyline, st.fromM, st.toM), FADE[i]))
    return {
      type: 'FeatureCollection',
      features: [
        ...line('done', sliceLine(route.polyline, 0, current.fromM)),
        ...ahead.reverse(),
        ...line('leg', sliceLine(route.polyline, current.fromM, current.toM)),
      ],
    }
  }, [route, current, steps, at])

  const me = useMyPosition(!!route)

  useEffect(() => {
    if (import.meta.env.DEV)
      postScene({
        route: routeLine ?? null,
        polyline: route?.polyline ?? null,
        home: prefs.home ?? null,
        car: car?.at ?? null,
      })
  }, [routeLine, route, prefs.home, car])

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
        me={me}
        faces={faces}
        route={routeLine}
        bottomInset={sheetH}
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
      <Sheet
        screen={
          showStats
            ? 'stats'
            : parking
              ? 'park'
              : selected
                ? `face:${selected}`
                : route
                  ? `route:${showList ? 'list' : at}`
                  : car
                    ? 'car'
                    : 'home'
        }
        onInset={setSheetH}
      >
        {showStats ? (
          <StatsSheet onClose={() => setShowStats(false)} />
        ) : parking ? (
          <ParkFlow
            face={parking.faceId ? (byId.get(parking.faceId) ?? null) : null}
            point={parking.point}
            alongM={parkingAlongM}
            walk={parking.faceId ? walk?.get(parking.faceId) : undefined}
            locating={parking.locating}
            routeScore={parking.faceId ? scoreByFace.get(parking.faceId) : undefined}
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
            {stop && <StopDetail stop={stop} face={face} />}
            {face.disqualified && <p className="warn">Not offered: {face.disqualified}</p>}
            <button onClick={() => setSelected(null)}>Back</button>
          </>
        ) : route ? (
          <DriveGuide
            steps={steps}
            at={at}
            byId={byId}
            showList={showList}
            onStep={setStep}
            onShowList={(list) => setGuide({ route, at, list })}
            onPark={(faceId) => void startParking(undefined, faceId)}
            onEnd={() => setRoute(null)}
          />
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
      </Sheet>
    </div>
  )
}

function StopDetail({ stop, face }: { stop: RouteStop; face: BlockFace }) {
  return (
    <>
      {stop.stretch && (
        <p className="warn">
          Park {fmtStretchEnd(stop.stretch, face)}. Part of this curb has {stop.stretch.avoided.map(fmtRule).join('; ')}
          .
        </p>
      )}
      {stop.justSweptUntil && (
        <p className="badge swept">Just Swept — stay in car until {fmtTime(stop.justSweptUntil)}</p>
      )}
      <p>
        Next ticket <b>{fmtWhen(stop.nextTicket)}</b> · runway {fmtRunway(stop.runwayHours)}
      </p>
    </>
  )
}

/** The part of a polyline between `fromM` and `toM` meters from its start. */
function sliceLine(line: LngLat[], fromM: number, toM: number): LngLat[] {
  const out: LngLat[] = []
  let walked = 0
  const lerp = (a: LngLat, b: LngLat, t: number): LngLat => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const d = haversineMeters(a, b)
    const lo = walked
    const hi = walked + d
    walked = hi
    if (hi < fromM || d === 0) continue
    if (!out.length) out.push(lerp(a, b, Math.max(0, (fromM - lo) / d)))
    if (hi >= toM) {
      out.push(lerp(a, b, (toM - lo) / d))
      break
    }
    out.push(b)
  }
  return out
}

const FADE = [0.55, 0.3, 0.14]

/**
 * While a drive is open, move the guide forward once GPS shows the car has driven past the current block: the next
 * leg lights up as you reach it. Only ever moves forward, and only when the car is on the route.
 */
function useFollowDrive(route: Route | null, steps: DriveStep[], at: number, setStep: (i: number) => void) {
  const latest = useRef({ steps, at, setStep })
  useEffect(() => {
    latest.current = { steps, at, setStep }
  })
  useEffect(() => {
    if (!route?.path || !('geolocation' in navigator)) return
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const { steps, at, setStep } = latest.current
        const cur = steps[at]
        if (!cur) return
        const p: LngLat = [pos.coords.longitude, pos.coords.latitude]
        const hit = locateOnLine(route.polyline, p, cur.fromM - 50)
        if (!hit || hit.offM > 30 || hit.alongM < cur.toM + 15) return
        const i = steps.findIndex((st) => st.toM >= hit.alongM)
        if (i > at) setStep(i)
      },
      undefined,
      { enableHighAccuracy: true, maximumAge: 2000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [route])
}

/** Where `p` falls along a polyline, searching from `minM` on: meters along, and meters off the line. */
function locateOnLine(line: LngLat[], p: LngLat, minM: number): { alongM: number; offM: number } | null {
  let walked = 0
  let best: { alongM: number; offM: number } | null = null
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180)
  const ky = 110_540
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const d = haversineMeters(a, b)
    if (walked + d >= minM && d > 0) {
      const ax = (a[0] - p[0]) * kx
      const ay = (a[1] - p[1]) * ky
      const bx = (b[0] - p[0]) * kx
      const by = (b[1] - p[1]) * ky
      const t = Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
      const off = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay))
      if (!best || off < best.offM - 1) best = { alongM: walked + t * d, offM: off }
    }
    walked += d
  }
  return best
}

/** Where you are while a drive is open, for the blue dot. */
function useMyPosition(active: boolean): LngLat | null {
  const [me, setMe] = useState<LngLat | null>(null)
  useEffect(() => {
    if (!active || !('geolocation' in navigator)) return
    const id = navigator.geolocation.watchPosition(
      (pos) => setMe([pos.coords.longitude, pos.coords.latitude]),
      undefined,
      { enableHighAccuracy: true, maximumAge: 2000 },
    )
    return () => {
      navigator.geolocation.clearWatch(id)
      setMe(null)
    }
  }, [active])
  return me
}
