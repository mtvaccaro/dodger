import { useMemo, useRef, useState } from 'react'
import { CAR_LABEL, type CarSize } from '../engine/car.ts'
import type { LngLat } from '../engine/geo.ts'
import { type BlockPaint, DEFAULT_ZONES, type ZoneLimits } from '../engine/zones.ts'
import { usePrefs } from '../store/prefs.ts'
import { PAINT_COLOR, ZONE_COLOR } from './colors.ts'
import { cellIndex, cellOf, cellRing, gridFor, MARK_AREAS, type PaintedCells, resolveCells } from '../engine/cells.ts'
import type * as maplibregl from 'maplibre-gl'
import { MapView } from './MapView.tsx'
import { PlaceSearch } from './PlaceSearch.tsx'
import { ZoneEditor } from './ZoneEditor.tsx'
import { MAX_ZONE_MIN, reachTable, zoneRings } from './zoneRings.ts'
import { useDataset, useWalkZones } from './useDataset.ts'

type Step = 'home' | 'zones' | 'car'

export function Onboarding() {
  const prefs = usePrefs()
  const ds = useDataset()
  const [step, setStep] = useState<Step>('home')
  const [home, setHome] = useState<LngLat | null>(prefs.home)
  /** What search found for home, until the pin is moved by hand. */
  const [homeLabel, setHomeLabel] = useState<string | null>(null)
  const [focus, setFocus] = useState<LngLat | null>(null)
  const [zones, setZones] = useState<ZoneLimits>(prefs.zones ?? DEFAULT_ZONES)
  const [carSize, setCarSize] = useState<CarSize>(prefs.carSize)
  const [rightSide, setRightSide] = useState(prefs.rightSidePreferred)
  const [school, setSchool] = useState(prefs.schoolHolidays)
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

  const finish = () => {
    prefs.set({
      home,
      zones,
      paintedCells: cellsPref,
      carSize,
      rightSidePreferred: rightSide,
      schoolHolidays: school,
      onboarded: true,
    })
  }

  return (
    <div className="app">
      <MapView
        home={home}
        onMap={setMap}
        rings={step === 'car' && table ? zoneRings(table, zones) : undefined}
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
        {step === 'home' && (
          <>
            <h2>Where do you live?</h2>
            <PlaceSearch
              placeholder="Your address or cross streets"
              value={homeLabel ?? undefined}
              onPick={(p) => {
                setHome(p.at)
                setHomeLabel(p.title)
                setFocus(p.at)
              }}
            />
            <p className="hint">
              {home
                ? 'Tap the map to move the pin to your door. Walk times are measured along streets from here.'
                : 'Or tap the map to drop your home pin. Walk times are measured along streets from here.'}
            </p>
            <button className="primary" disabled={!home} onClick={() => setStep('zones')}>
              Next
            </button>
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
                <details className="fine-tune">
                  <summary>Fine-tune</summary>
                  <ZoneSlider
                    label="Green · auto-take"
                    color={ZONE_COLOR.green}
                    value={zones.green}
                    min={2}
                    max={zones.yellow - 1}
                    onChange={(green) => setZones({ ...zones, green })}
                  />
                  <ZoneSlider
                    label="Yellow · try my luck"
                    color={ZONE_COLOR.yellow}
                    value={zones.yellow}
                    min={zones.green + 1}
                    max={zones.red - 1}
                    onChange={(yellow) => setZones({ ...zones, yellow })}
                  />
                  <ZoneSlider
                    label="Red · desperation only"
                    color={ZONE_COLOR.red}
                    value={zones.red}
                    min={zones.yellow + 1}
                    max={MAX_ZONE_MIN}
                    onChange={(red) => setZones({ ...zones, red })}
                  />
                </details>
              </>
            )}
            <div className="row">
              <button onClick={() => setStep('home')}>Back</button>
              <button className="primary" onClick={() => setStep('car')}>
                Next
              </button>
            </div>
          </>
        )}
        {step === 'car' && (
          <>
            <h2>Your car</h2>
            <div className="segmented" role="radiogroup" aria-label="Car size">
              {(Object.keys(CAR_LABEL) as CarSize[]).map((s) => (
                <button
                  key={s}
                  role="radio"
                  aria-checked={carSize === s}
                  className={carSize === s ? 'on' : ''}
                  onClick={() => setCarSize(s)}
                >
                  {CAR_LABEL[s]}
                </button>
              ))}
            </div>
            <label className="toggle">
              <input type="checkbox" checked={rightSide} onChange={(e) => setRightSide(e.target.checked)} />
              Prefer the right-hand curb on one-way streets
            </label>
            <label className="toggle">
              <input type="checkbox" checked={school} onChange={(e) => setSchool(e.target.checked)} />
              Lift SCHOOL DAYS rules during public school breaks
            </label>
            <div className="row">
              <button onClick={() => setStep('zones')}>Back</button>
              <button className="primary" onClick={finish}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function ZoneSlider(props: {
  label: string
  color: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  return (
    <label className="slider">
      <span>
        <i style={{ background: props.color }} /> {props.label}
      </span>
      <span className="value">≤ {props.value} min</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  )
}
