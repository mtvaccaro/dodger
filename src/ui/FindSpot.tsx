import { Callout } from './Callout.tsx'
import { Button } from './Button.tsx'
import { List, SwitchRow } from './List.tsx'
import { ScreenHeader } from './ScreenHeader.tsx'
import { CircleAlert, MapPin } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { nyDay, nyInstant } from '../engine/time.ts'
import type { LngLat } from '../engine/geo.ts'
import type { Place } from '../engine/places.ts'
import { PlaceSearch } from './PlaceSearch.tsx'
import type { RouteMode } from './planner.ts'

export type FindRequest = {
  mode: RouteMode
  target: Date | null
  /** When the drive starts; null for now. */
  startAt: Date | null
  /** Park near this instead of home. */
  near?: LngLat | null
  /** Also offer metered curbs. On by default for an errand (parking near somewhere else), off for home. */
  metered?: boolean
}

type Props = {
  busy: boolean
  disabled?: boolean
  error?: string | null
  onPlan: (req: FindRequest) => void
  onBack?: () => void
  /** Extras under the choices (map legend, farther-blocks toggle). */
  children?: ReactNode
  /** Somewhere other than home to park near, picked by tapping the map; null while not chosen. */
  near: LngLat | null
  nearMode: 'home' | 'other'
  onNearMode: (m: 'home' | 'other') => void
  /** A place picked in search to park near. */
  onNearPick: (p: Place) => void
  /** What search found for `near`, until it's moved by hand. */
  nearLabel?: string | null
  /** The choices behind the drive in progress, to start from. */
  initial?: FindRequest | null
}

const GOALS: { mode: RouteMode; title: string; hint: string }[] = [
  { mode: 'max', title: 'Longest stay', hint: 'Go as long as possible before you move again.' },
  { mode: 'quick', title: 'Close to home', hint: 'As close as possible, good for a day or more.' },
  { mode: 'target', title: 'Good until…', hint: 'As close as possible, good until a day you pick.' },
]

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' })
const DAY_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
/** A trip's end is midnight after the day you're back: name that day. */
const tripBack = (end: Date) => DAY_DATE.format(new Date(end.getTime() - 60_000))

/** Opened from a drive: change what it optimizes for, where it parks near, or when, and plan again. */
export function FindSpot({
  busy,
  disabled,
  error,
  onPlan,
  onBack,
  children,
  near,
  nearMode,
  onNearMode,
  onNearPick,
  nearLabel,
  initial,
}: Props) {
  const [mode, setMode] = useState<RouteMode>(initial?.mode ?? 'max')
  // Until you flip it, meters follow where you're parking: on for an errand, off for home.
  const [meteredSet, setMetered] = useState<boolean | null>(initial ? (initial.metered ?? null) : null)
  const metered = meteredSet ?? nearMode === 'other'
  const [dayOffset, setDayOffset] = useState(2)
  const [time, setTime] = useState('09:00')
  const [openedAt] = useState(() => Date.now())
  const target = () => {
    const d = nyDay(new Date(), dayOffset)
    const [h, m] = time.split(':').map(Number)
    return nyInstant(d.year, d.month, d.day, h * 60 + m)
  }

  return (
    <>
      <ScreenHeader title="Route options" onBack={onBack} />
      <p className="label">Park near</p>
      <div className="segmented" role="radiogroup" aria-label="Park near">
        {(
          [
            ['home', 'Home'],
            ['other', 'Somewhere else'],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            role="radio"
            aria-checked={nearMode === m}
            className={nearMode === m ? 'on' : ''}
            onClick={() => onNearMode(m)}
          >
            {label}
          </button>
        ))}
      </div>
      {nearMode === 'other' && (
        <>
          <PlaceSearch
            placeholder="Address, place or cross streets"
            value={nearLabel ?? undefined}
            onPick={onNearPick}
          />
          <p className="hint near-hint">
            <MapPin size={14} aria-hidden />
            {near ? 'Tap the map to move the pin.' : 'Or tap the map where you’re headed.'}
          </p>
        </>
      )}
      <p className="label">Goal</p>
      <div className="choices" role="radiogroup" aria-label="Goal">
        {[
          ...GOALS,
          // Planned from a trip: its goal stays on offer, good through the day you're back.
          ...(initial?.mode === 'trip' && initial.target
            ? [{ mode: 'trip' as const, title: 'Lasts the trip', hint: `Good through ${tripBack(initial.target)}.` }]
            : []),
        ].map((g) => (
          <button
            key={g.mode}
            role="radio"
            aria-checked={mode === g.mode}
            className={mode === g.mode ? 'choice on' : 'choice'}
            onClick={() => setMode(g.mode)}
          >
            <b>{g.mode === 'quick' && nearMode === 'other' ? 'Close to there' : g.title}</b>
            <small>{g.hint}</small>
          </button>
        ))}
      </div>
      {mode === 'target' && (
        <div className="until">
          <div className="chips" role="radiogroup" aria-label="Good until">
            {[1, 2, 3, 4, 5, 6, 7].map((o) => (
              <Button
                key={o}
                variant="secondary"
                role="radio"
                aria-checked={dayOffset === o}
                className={dayOffset === o ? 'day on' : 'day'}
                onClick={() => setDayOffset(o)}
              >
                {o === 1 ? 'Tomorrow' : WEEKDAY.format(new Date(openedAt + o * 86400_000))}
              </Button>
            ))}
          </div>
          <label className="field">
            at
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
      )}
      <List>
        <SwitchRow
          title="I'm OK with meters"
          sub="Free spots still come first"
          checked={metered}
          onChange={setMetered}
        />
        {children}
      </List>
      <Button
        variant="primary"
        size="lg"
        disabled={busy || disabled || (nearMode === 'other' && !near)}
        onClick={() =>
          onPlan({
            mode,
            target: mode === 'target' ? target() : mode === 'trip' ? (initial?.target ?? null) : null,
            // A route for later is planned from the parked card; options keep its time as it was.
            startAt: initial?.startAt ?? null,
            near: nearMode === 'other' ? near : null,
            metered,
          })
        }
      >
        {busy ? 'Planning…' : 'Find a spot'}
      </Button>
      {error && <Callout tone="alert" icon={CircleAlert} title={error} />}
    </>
  )
}
