import { useMemo, useState } from 'react'
import { CAR_LABEL, type CarSize } from '../engine/car.ts'
import type { LngLat } from '../engine/geo.ts'
import { DEFAULT_ZONES, type ZoneLimits } from '../engine/zones.ts'
import { usePrefs } from '../store/prefs.ts'
import { ZONE_COLOR } from './colors.ts'
import type * as maplibregl from 'maplibre-gl'
import { MapView } from './MapView.tsx'
import { ZoneEditor } from './ZoneEditor.tsx'
import { MAX_ZONE_MIN, reachTable, zoneRings } from './zoneRings.ts'
import { useDataset, useWalkZones } from './useDataset.ts'

type Step = 'home' | 'zones' | 'car'

export function Onboarding() {
  const prefs = usePrefs()
  const ds = useDataset()
  const [step, setStep] = useState<Step>('home')
  const [home, setHome] = useState<LngLat | null>(prefs.home)
  const [zones, setZones] = useState<ZoneLimits>(prefs.zones ?? DEFAULT_ZONES)
  const [carSize, setCarSize] = useState<CarSize>(prefs.carSize)
  const [rightSide, setRightSide] = useState(prefs.rightSidePreferred)
  const [school, setSchool] = useState(prefs.schoolHolidays)

  // Walk times don't depend on the zone limits, so this stays put while the rings are being resized.
  const walk = useWalkZones(ds, home, DEFAULT_ZONES)
  const table = useMemo(() => (ds && walk && home ? reachTable(ds, walk, home) : null), [ds, walk, home])
  const [map, setMap] = useState<maplibregl.Map | null>(null)

  const finish = () => {
    prefs.set({ home, zones, carSize, rightSidePreferred: rightSide, schoolHolidays: school, onboarded: true })
  }

  return (
    <div className="app">
      <MapView
        home={home}
        onMap={setMap}
        rings={step === 'car' && table ? zoneRings(table, zones) : undefined}
        onMapClick={step === 'home' ? setHome : undefined}
      />
      {step === 'zones' && map && home && table && (
        <ZoneEditor map={map} home={home} zones={zones} table={table} onChange={setZones} />
      )}
      <div className="sheet">
        {step === 'home' && (
          <>
            <h2>Where do you live?</h2>
            <p className="hint">Tap the map to drop your home pin. Walk times are measured along streets from here.</p>
            <button className="primary" disabled={!home} onClick={() => setStep('zones')}>
              Next
            </button>
          </>
        )}
        {step === 'zones' && (
          <>
            <h2>How far will you walk?</h2>
            <p className="hint">
              Drag a ring, or pinch near it, to set how far each zone reaches. Green is a spot you'd always take; red,
              only when nothing closer turns up.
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
