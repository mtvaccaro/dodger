import { ChevronLeft, ChevronRight, House, LocateFixed } from 'lucide-react'
import type * as maplibregl from 'maplibre-gl'
import { useMemo, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import type { Place } from '../engine/places.ts'
import { DEFAULT_ZONES, WALK_CHOICES, walkChoice, zonesForWalk, type ZoneLimits } from '../engine/zones.ts'
import { usePrefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { ZONE_COLOR } from './colors.ts'
import { MapView } from './MapView.tsx'
import { PlaceSearch } from './PlaceSearch.tsx'
import { useDataset, useWalkZones } from './useDataset.ts'
import { ZoneEditor } from './ZoneEditor.tsx'
import { reachTable, zoneRings } from './zoneRings.ts'
import './onboarding.css'

export type SetupStart = 'where' | 'home'

type Props = {
  /** 'where': the first Find a spot asks where to park near; 'home': straight to home and walk distance. */
  start: SetupStart
  /** Over Home, rather than in place of it. */
  overlay?: boolean
  /** The main button: "Plan my route" from Find a spot, "Save" from Settings. */
  doneLabel: string
  /** Home and walk distance are saved; go on (plan the route, or back to the app). */
  onDone: () => void
  onBack: () => void
  /** "Where I am now": plan from your position (the location ask comes from the caller's locate()). */
  onHere?: () => void
  /** "Somewhere else": plan near a place from search. */
  onSomewhere?: (p: Place) => void
}

/**
 * Where to park near, asked at the first Find a spot rather than in onboarding, and home and walk distance on one
 * screen: the rings draw around home as soon as it's picked, and one walk answer (5, 10 or 15 minutes) sizes all
 * three. Adjust rings opens the ring editor for anyone who wants them by hand. Settings → Home opens it too.
 */
export function HomeSetup({ start, overlay, doneLabel, onDone, onBack, onHere, onSomewhere }: Props) {
  const prefs = usePrefs()
  const ds = useDataset()
  const [phase, setPhase] = useState<SetupStart>(start)
  const [home, setHome] = useState<LngLat | null>(prefs.home)
  /** What search found for home, until the pin is moved by hand. */
  const [homeLabel, setHomeLabel] = useState<string | null>(null)
  // Rings sized by hand before stay as they are until a walk answer is tapped.
  const [zones, setZones] = useState<ZoneLimits>(prefs.zones ?? DEFAULT_ZONES)
  const [adjusting, setAdjusting] = useState(false)
  const [map, setMap] = useState<maplibregl.Map | null>(null)

  // Walk times don't depend on the ring sizes, so this stays put while they change.
  const walk = useWalkZones(ds, home, DEFAULT_ZONES)
  const table = useMemo(() => (ds && walk && home ? reachTable(ds, walk, home) : null), [ds, walk, home])
  const rings = useMemo(() => (table && !adjusting ? zoneRings(table, zones) : undefined), [table, zones, adjusting])
  const picked = walkChoice(zones)
  // Frame all three rings around home, so a walk answer shows how far it reaches; the editor frames its own.
  const frame = useMemo(() => {
    if (!home || !table || adjusting) return undefined
    const r = table[Math.min(table.length - 1, zones.red)]
    const dLat = r / 110_540
    const dLng = r / (111_320 * Math.cos((home[1] * Math.PI) / 180))
    return [
      [home[0] - dLng, home[1] - dLat],
      [home[0] + dLng, home[1] + dLat],
    ] as LngLat[]
  }, [home, table, zones.red, adjusting])

  const save = () => {
    track('home_set', { home_from_search: homeLabel != null, walk_minutes: picked, custom_rings: picked == null })
    usePrefs.getState().set({ home, zones })
    onDone()
  }

  if (phase === 'where')
    return (
      <div className={`app first-run${overlay ? ' fr-overlay' : ''}`}>
        <div className="fr-page fr-where">
          <button className="fr-back" aria-label="Back" onClick={onBack}>
            <ChevronLeft size={20} />
          </button>
          <div className="fr-head">
            <h1>Park near where?</h1>
            <p>Dodger plans a drive past the curbs near there that stay legal longest.</p>
          </div>
          <button className="fr-opt" onClick={() => setPhase('home')}>
            <span className="fr-ic">
              <House size={20} />
            </span>
            <span className="fr-opt-text">
              <b>Home</b>
              <span>Set it once and it's the default</span>
            </span>
            <ChevronRight size={18} />
          </button>
          {onHere && (
            <button className="fr-opt" onClick={onHere}>
              <span className="fr-ic">
                <LocateFixed size={20} />
              </span>
              <span className="fr-opt-text">
                <b>Where I am now</b>
                <span>Uses your location</span>
              </span>
              <ChevronRight size={18} />
            </button>
          )}
          {onSomewhere && <PlaceSearch placeholder="Somewhere else" onPick={onSomewhere} />}
        </div>
      </div>
    )

  return (
    <div className={`app first-run fr-setup${overlay ? ' fr-overlay' : ''}`}>
      <MapView
        home={home}
        onMap={setMap}
        frame={frame}
        bottomInset={300}
        rings={rings}
        onMapClick={
          adjusting
            ? undefined
            : (p) => {
                setHome(p)
                setHomeLabel(null)
              }
        }
      />
      {adjusting && map && home && table && (
        <ZoneEditor map={map} home={home} zones={zones} table={table} onChange={setZones} />
      )}
      <button
        className="fr-back on-map"
        aria-label="Back"
        onClick={() => (adjusting ? setAdjusting(false) : start === 'where' ? setPhase('where') : onBack())}
      >
        <ChevronLeft size={20} />
      </button>
      <div className="sheet">
        {adjusting ? (
          <>
            <h2>Adjust rings</h2>
            <p className="hint">Drag a ring, or pinch near it. Green is a spot you'd always take; red, only when nothing closer turns up.</p>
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
            <button className="primary big" onClick={() => setAdjusting(false)}>
              Done
            </button>
          </>
        ) : (
          <>
            <h2>Where's home?</h2>
            <PlaceSearch
              placeholder="Address or cross streets"
              value={homeLabel ?? undefined}
              onPick={(p) => {
                setHome(p.at)
                setHomeLabel(p.title)
              }}
            />
            {home ? (
              <div className="fr-walk">
                <b id="walk-q">How far will you walk from the car?</b>
                <div className="fr-chips" role="radiogroup" aria-labelledby="walk-q">
                  {WALK_CHOICES.map((m) => (
                    <button
                      key={m}
                      role="radio"
                      aria-checked={picked === m}
                      className={picked === m ? 'picked' : ''}
                      onClick={() => setZones(zonesForWalk(m))}
                    >
                      {m} min
                    </button>
                  ))}
                </div>
                <p className="hint small">
                  {picked == null ? `Your rings: ${zones.green}, ${zones.yellow} and ${zones.red} min. ` : ''}
                  Green curbs come first. Red only when nothing closer is good.{' '}
                  <button className="text-link" onClick={() => setAdjusting(true)}>
                    Adjust rings
                  </button>
                </p>
              </div>
            ) : (
              <p className="hint small">A corner is enough, or tap the map. Today, it's saved on this phone.</p>
            )}
            <button className="primary big" disabled={!home} onClick={save}>
              {doneLabel}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
