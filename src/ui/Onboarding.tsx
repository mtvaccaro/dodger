import { useEffect, useMemo, useRef, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import { type BlockPaint, DEFAULT_ZONES, type ZoneLimits } from '../engine/zones.ts'
import { usePrefs } from '../store/prefs.ts'
import { PAINT_COLOR, ZONE_COLOR } from './colors.ts'
import { cellIndex, cellOf, cellRing, gridFor, MARK_AREAS, type PaintedCells, resolveCells } from '../engine/cells.ts'
import type * as maplibregl from 'maplibre-gl'
import { MapView } from './MapView.tsx'
import { PlaceSearch } from './PlaceSearch.tsx'
import { PrivacyNote } from './PrivacyNote.tsx'
import { ZoneEditor } from './ZoneEditor.tsx'
import { reachTable } from './zoneRings.ts'
import { useDataset, useWalkZones } from './useDataset.ts'
import { track } from './analytics.ts'
import { AndroidInstall } from './InstallGate.tsx'
import { canPromptInstall, isStandalone } from './platform.ts'

type Step = 'home' | 'zones' | 'install'
const STEP_INDEX: Record<Step, number> = { home: 1, zones: 2, install: 3 }

export function Onboarding() {
  const prefs = usePrefs()
  const ds = useDataset()
  const [step, setStep] = useState<Step>('home')
  const [privacy, setPrivacy] = useState(false)
  const [home, setHome] = useState<LngLat | null>(prefs.home)
  /** What search found for home, until the pin is moved by hand. */
  const [homeLabel, setHomeLabel] = useState<string | null>(null)
  const [focus, setFocus] = useState<LngLat | null>(null)
  const [zones, setZones] = useState<ZoneLimits>(prefs.zones ?? DEFAULT_ZONES)
  // null: the suggested squares, until you tap one.
  const [cellsPref, setCells] = useState<PaintedCells | null>(prefs.paintedCells ?? null)
  const grid = useMemo(() => (ds ? gridFor(ds) : null), [ds])
  const index = useMemo(() => (ds && grid ? cellIndex(ds, grid) : null), [ds, grid])
  const cells = useMemo(() => (ds ? resolveCells(ds, cellsPref) : {}), [ds, cellsPref])
  /** Zones step: size the rings, or paint exceptions block by block. */
  const [tool, setTool] = useState<'rings' | 'paint'>('rings')
  const [brush, setBrush] = useState<BlockPaint>('always')
  /** The stroke under way: marking squares with the brush, or clearing them; pending until it reaches one. */
  const stroke = useRef<'paint' | 'clear' | 'pending'>('pending')
  const [pops, setPops] = useState<{ id: number; x: number; y: number; color: string }[]>([])
  const popId = useRef(0)

  // Walk times don't depend on the zone limits, so this stays put while the rings are being resized.
  const walk = useWalkZones(ds, home, DEFAULT_ZONES)
  const table = useMemo(() => (ds && walk && home ? reachTable(ds, walk, home) : null), [ds, walk, home])
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const painting = step === 'zones' && tool === 'paint'

  // The walkthrough funnel: started, each step seen and finished, then done.
  const startedAt = useRef(0)
  const stepsDone = useRef(0)
  useEffect(() => {
    if (startedAt.current) return
    startedAt.current = Date.now()
    track('walkthrough_started', { entry_point: isStandalone() ? 'home_screen' : 'browser' })
  }, [])
  const lastViewed = useRef<Step | null>(null)
  useEffect(() => {
    if (lastViewed.current === step) return
    lastViewed.current = step
    track('walkthrough_step_viewed', { step_name: step, step_index: STEP_INDEX[step] })
  }, [step])
  const completeStep = (s: Step, props: Record<string, string | boolean | null> = {}) => {
    stepsDone.current++
    track('walkthrough_step_completed', { step_name: s, step_index: STEP_INDEX[s], ...props })
  }

  // Mark mode: just the squares on the plain map.
  const squares = useMemo(() => {
    if (!painting || !grid || !index) return undefined
    return {
      type: 'FeatureCollection' as const,
      features: [...index.cells].map((key) => ({
        type: 'Feature' as const,
        properties: { key, state: cells[key] ?? '' },
        geometry: { type: 'Polygon' as const, coordinates: [cellRing(grid, key)] },
      })),
    }
  }, [painting, grid, index, cells])
  /** Tap a square to paint it, tap it again to clear it; drag to do a run of them the same way. */
  const paint = (p: LngLat, start: boolean) => {
    if (!grid || !index) return
    if (start) stroke.current = 'pending'
    const key = cellOf(grid, p)
    if (!index.cells.has(key)) return
    // The first square a stroke reaches decides it: a marked one starts clearing, an empty one starts marking.
    if (stroke.current === 'pending') stroke.current = cells[key] ? 'clear' : 'paint'
    const mode = stroke.current
    const want = mode === 'clear' ? undefined : brush
    if (cells[key] === want) return
    const next = { ...cells }
    if (want) next[key] = want
    else delete next[key]
    setCells(next)
    // A little pop where it changed, and a tick on phones that can.
    if (map) {
      const c = map.project(p)
      const id = ++popId.current
      setPops((ps) => [...ps, { id, x: c.x, y: c.y, color: want ? PAINT_COLOR[want] : '#ffffff' }])
      setTimeout(() => setPops((ps) => ps.filter((q) => q.id !== id)), 450)
    }
    navigator.vibrate?.(want ? 12 : 6)
  }
  const counts = Object.values(cells).reduce((n, v) => ({ ...n, [v]: n[v] + 1 }), { always: 0, never: 0 } as Record<
    BlockPaint,
    number
  >)

  const finish = (how: 'done' | 'skipped' = 'done') => {
    if (how === 'skipped') track('walkthrough_skipped', { step_name: step, step_index: STEP_INDEX[step] })
    else completeStep(step, step === 'zones' ? { painted: cellsPref != null } : {})
    // Android shares storage between Chrome and the installed app, so offer install after setup, not before.
    if (step === 'zones' && canPromptInstall() && !isStandalone()) {
      setStep('install')
      return
    }
    track('walkthrough_completed', {
      steps_completed_count: stepsDone.current,
      time_on_walkthrough_seconds: Math.round((Date.now() - startedAt.current) / 1000),
      painted: cellsPref != null,
    })
    prefs.set({
      home,
      zones,
      paintedCells: cellsPref,
      onboarded: true,
    })
  }

  return (
    <div className="app">
      <MapView
        home={home}
        onMap={setMap}
        onPaint={painting ? paint : undefined}
        squares={squares}
        focus={focus}
        onMapClick={
          step === 'home'
            ? (p) => {
                setHome(p)
                setHomeLabel(null)
              }
            : undefined
        }
      />
      {step === 'zones' && tool === 'rings' && map && home && table && (
        <ZoneEditor map={map} home={home} zones={zones} table={table} onChange={setZones} />
      )}
      {pops.map((q) => (
        <span key={q.id} className="paint-pop" style={{ left: q.x, top: q.y, borderColor: q.color }} />
      ))}
      <div className="sheet">
        {step === 'home' && privacy && <PrivacyNote onBack={() => setPrivacy(false)} backLabel="Back" />}
        {step === 'home' && !privacy && (
          <>
            <h2>Where do you park most nights?</h2>
            <PlaceSearch
              placeholder="Cross streets, like 7th Ave & Union"
              value={homeLabel ?? undefined}
              onPick={(p) => {
                setHome(p.at)
                setHomeLabel(p.title)
                setFocus(p.at)
              }}
            />
            <p className="hint">
              {home
                ? 'Tap the map to move the pin. Walk times are measured along streets from here. Saved only on this phone.'
                : 'Dodger looks for curbs within a short walk of here. A corner is enough, or tap the map. Saved only on this phone.'}{' '}
              <button className="text-link" onClick={() => setPrivacy(true)}>
                What Dodger stores
              </button>
            </p>
            <button className="primary" disabled={!home} onClick={() => {
                completeStep('home', { home_from_search: homeLabel != null })
                setStep('zones')
              }}>
              Next
            </button>
          </>
        )}
        {step === 'install' && (
          <>
            <h2>Put Dodger on your Home Screen</h2>
            <p className="hint">One tap to open it next time, and your reminders come from Dodger instead of Chrome.</p>
            <div className="row">
              <button onClick={() => finish('skipped')}>Not now</button>
              <AndroidInstall surface="onboarding" onDone={() => finish()} />
            </div>
          </>
        )}
        {step === 'zones' && (
          <>
            <h2>How far will you walk?</h2>
            {MARK_AREAS && (
              <div className="segmented" role="radiogroup" aria-label="Zone tool">
                {(
                  [
                    ['rings', 'By walk time'],
                    ['paint', 'Mark areas'],
                  ] as const
                ).map(([t, label]) => (
                  <button
                    key={t}
                    role="radio"
                    aria-checked={tool === t}
                    className={tool === t ? 'on' : ''}
                    onClick={() => setTool(t)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {tool === 'paint' ? (
              <>
                <p className="hint">
                  Tap a square to mark it, tap again to clear it, or drag across a few. Two fingers move the map. Marked
                  squares win over walk time.
                </p>
                <div className="segmented brushes" role="radiogroup" aria-label="Brush">
                  {(
                    [
                      ['always', 'Always OK'],
                      ['never', 'Never'],
                    ] as const
                  ).map(([b, label]) => (
                    <button
                      key={b}
                      role="radio"
                      aria-checked={brush === b}
                      className={brush === b ? 'on' : ''}
                      onClick={() => setBrush(b)}
                    >
                      <i style={{ background: PAINT_COLOR[b] }} />
                      {label}
                    </button>
                  ))}
                </div>
                <p className="hint paint-count">
                  <span>
                    {counts.always + counts.never === 0
                      ? 'Nothing marked.'
                      : `${counts.always} square${counts.always === 1 ? '' : 's'} always OK · ${counts.never} never`}
                  </span>
                  {cellsPref === null ? (
                    <span>Suggested: 4th Ave and Flatbush never, Prospect Park West always</span>
                  ) : (
                    <button className="ghost small" onClick={() => setCells(null)}>
                      Back to suggested
                    </button>
                  )}
                  {counts.always + counts.never > 0 && (
                    <button className="ghost small" onClick={() => setCells({})}>
                      Clear all
                    </button>
                  )}
                </p>
              </>
            ) : (
              <>
                <p className="hint">
                  Drag a ring, or pinch near it, to set how far each zone reaches. Green is a spot you'd always take;
                  red, only when nothing closer turns up.
                </p>
                <div className="legend zone-values">
                  <span>
                    <i style={{ background: ZONE_COLOR.green }} />≤ {zones.green} min
                  </span>
                  <span>
                    <i style={{ background: ZONE_COLOR.yellow }} />≤ {zones.yellow} min
                  </span>
                  <span>
                    <i style={{ background: ZONE_COLOR.red }} />≤ {zones.red} min
                  </span>
                </div>
              </>
            )}
            <div className="row">
              <button onClick={() => setStep('home')}>Back</button>
              <button className="primary" onClick={() => finish()}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
