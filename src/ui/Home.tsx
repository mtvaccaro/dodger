import { useMemo, useState } from 'react'
import { usePrefs } from '../store/prefs.ts'
import { MUTED, ZONE_COLOR } from './colors.ts'
import { blockFaceGeoJSON } from './dataset.ts'
import { MapView } from './MapView.tsx'
import { useDataset, useWalkZones } from './useDataset.ts'

export function Home() {
  const prefs = usePrefs()
  const ds = useDataset()
  const walk = useWalkZones(ds, prefs.home, prefs.zones)
  const [selected, setSelected] = useState<string | null>(null)

  const faces = useMemo(() => {
    if (!ds || !walk) return undefined
    const byId = new Map(ds.blockFaces.map((b) => [b.id, b]))
    return blockFaceGeoJSON(ds, (id) => {
      const w = walk.get(id)!
      const b = byId.get(id)!
      if (w.zone === 'out' || (w.zone === 'red' && !prefs.expandRed)) return null
      if (b.disqualified) return b.disqualified === 'noData' ? null : { color: MUTED, opacity: 0.6 }
      return { color: ZONE_COLOR[w.zone], width: id === selected ? 2 : 1 }
    })
  }, [ds, walk, prefs.expandRed, selected])

  const face = selected && ds ? ds.blockFaces.find((b) => b.id === selected) : null
  const info = selected ? walk?.get(selected) : null

  return (
    <div className="app">
      <MapView home={prefs.home} faces={faces} onFaceClick={setSelected} onMapClick={() => setSelected(null)} />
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
              {face.from} → {face.to} · {face.side === 'L' ? 'left' : 'right'} curb · {Math.round(info.minutes)} min
              walk
            </p>
            {face.disqualified && <p className="warn">Not offered: {face.disqualified}</p>}
          </>
        ) : (
          <button className={prefs.expandRed ? 'on' : ''} onClick={() => prefs.set({ expandRed: !prefs.expandRed })}>
            {prefs.expandRed ? 'Hide Desperation Zone' : 'Expand to Desperation Zone'}
          </button>
        )}
      </div>
    </div>
  )
}
