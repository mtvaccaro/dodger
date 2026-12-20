import { Building2, CircleAlert, Loader2, MapPin, Search, Signpost, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { crossStreets, datasetBounds, matchCrossStreets, type Place } from '../engine/places.ts'
import { searchOnline } from './geocode.ts'
import { useDataset } from './useDataset.ts'

type Props = {
  placeholder: string
  onPick: (p: Place) => void
  /** What the field shows before anything is typed, such as the place picked last. */
  value?: string
  autoFocus?: boolean
}

const ICON = { address: MapPin, place: Building2, cross: Signpost }

/**
 * Type an address, a place or two cross streets. Cross streets come from the map data, so they work offline;
 * addresses and places come from the network a moment after you stop typing.
 */
export function PlaceSearch({ placeholder, onPick, value, autoFocus }: Props) {
  const ds = useDataset()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [online, setOnline] = useState<{ q: string; list: Place[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const crossings = useMemo(() => (ds ? crossStreets(ds) : []), [ds])
  // Results up to 400 m past the mapped area, so a place just over the edge can still be found.
  const bounds = useMemo(() => (ds ? datasetBounds(ds, 400) : null), [ds])
  const q = text.trim()

  useEffect(() => {
    if (q.length < 3 || !bounds) return
    const ctl = new AbortController()
    const id = setTimeout(() => {
      setBusy(true)
      searchOnline(q, bounds, ctl.signal)
        .then((list) => {
          setOnline({ q, list })
          setFailed(false)
        })
        .catch(() => !ctl.signal.aborted && setFailed(true))
        .finally(() => !ctl.signal.aborted && setBusy(false))
    }, 250)
    return () => {
      clearTimeout(id)
      ctl.abort()
    }
  }, [q, bounds])

  const cross = useMemo(() => matchCrossStreets(crossings, q), [crossings, q])
  const fresh = online && online.q === q ? online.list : []
  const results = cross.length ? [...cross, ...fresh].slice(0, 6) : fresh
  const settled = !busy && (online?.q === q || failed)

  const pick = (p: Place) => {
    setText('')
    setOpen(false)
    input.current?.blur()
    onPick(p)
  }

  return (
    <div className="place-search mp-mask">
      <label className={value ? 'search-field has-value' : 'search-field'}>
        <Search size={18} aria-hidden />
        <input
          ref={input}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          placeholder={value || placeholder}
          aria-label={placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) pick(results[0])
            if (e.key === 'Escape') setOpen(false)
          }}
        />
        {busy && q.length >= 3 ? (
          <Loader2 size={16} className="spin" aria-label="Searching" />
        ) : text ? (
          <button className="icon-btn clear" aria-label="Clear" onClick={() => setText('')}>
            <X size={16} />
          </button>
        ) : null}
      </label>
      {open && q.length >= 2 && (
        <ul className="search-results" role="listbox">
          {results.map((p) => {
            const Icon = ICON[p.kind]
            return (
              <li key={p.id}>
                <button role="option" aria-selected={false} onClick={() => pick(p)}>
                  <Icon size={18} aria-hidden />
                  <span>
                    <b>{p.title}</b>
                    {p.subtitle && <small>{p.subtitle}</small>}
                  </span>
                </button>
              </li>
            )
          })}
          {!results.length && settled && (
            <li className="search-empty">
              {failed ? (
                <>
                  <CircleAlert size={16} aria-hidden />
                  Can’t search addresses offline. Cross streets work, like “7th Ave & Union”.
                </>
              ) : (
                'Nothing found in Park Slope or nearby, from Atlantic Ave to Caton Ave. Try an address or cross streets, like “7th Ave & Union”.'
              )}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
