import { Callout } from './Callout.tsx'
import { CircleAlert, MapPin } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { nyDay, nyInstant } from '../engine/time.ts'
import type { LngLat } from '../engine/geo.ts'
import type { ParkedCar } from '../store/parking.ts'
import { fmtWhen } from './format.ts'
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
  car?: ParkedCar | null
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
  { mode: 'max', title: 'Longest stay', hint: 'Stays legal the longest, even if it’s farther.' },
  { mode: 'quick', title: 'Close to home', hint: 'The closest spot good for a day or more.' },
  { mode: 'target', title: 'Good until…', hint: 'The closest spot legal until a day you pick.' },
]

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' })

/** Opened from a drive: change what it optimizes for, where it parks near, or when, and plan again. */
export function FindSpot({
  car,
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
  const moveTime = car?.deadline ? new Date(car.deadline.getTime() - 45 * 60_000) : null
  // When you're driving: now, or a day (0 today … 6) and a time.
  const [whenDay, setWhenDay] = useState<number | null>(initial?.startAt ? dayOffsetOf(initial.startAt) : null)
  const [whenTime, setWhenTime] = useState(initial?.startAt ? hhmm(initial.startAt) : '08:00')
  const startAt = () => {
    if (whenDay == null) return null
    const d = nyDay(new Date(), whenDay)
    const [h, m] = whenTime.split(':').map(Number)
    return nyInstant(d.year, d.month, d.day, h * 60 + m)
  }
  const moveDay = moveTime && moveTime.getTime() > openedAt + 30 * 60_000 ? dayOffsetOf(moveTime) : null
  const atMove = moveTime != null && whenDay === moveDay && whenTime === hhmm(moveTime)

  const target = () => {
    const d = nyDay(new Date(), dayOffset)
    const [h, m] = time.split(':').map(Number)
    return nyInstant(d.year, d.month, d.day, h * 60 + m)
  }

  return (
    <>
      <div className="step-title">
        <h2>Route options</h2>
        {onBack && (
          <button className="ghost small" onClick={onBack}>
            Back
          </button>
        )}
      </div>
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
      <p className="label">What matters most?</p>
      <div className="choices" role="radiogroup" aria-label="What matters most?">
        {GOALS.map((g) => (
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
              <button
                key={o}
                role="radio"
                aria-checked={dayOffset === o}
                className={dayOffset === o ? 'day on' : 'day'}
                onClick={() => setDayOffset(o)}
              >
                {o === 1 ? 'Tomorrow' : WEEKDAY.format(new Date(openedAt + o * 86400_000))}
              </button>
            ))}
          </div>
          <label className="field">
            at
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
      )}
      <p className="label">When are you driving?</p>
      <div className="chips" role="radiogroup" aria-label="When are you driving?">
        <button
          role="radio"
          aria-checked={whenDay == null}
          className={whenDay == null ? 'day on' : 'day'}
          onClick={() => setWhenDay(null)}
        >
          Now
        </button>
        {moveDay != null && moveTime && (
          <button
            role="radio"
            aria-checked={atMove}
            className={atMove ? 'day on' : 'day'}
            onClick={() => {
              setWhenDay(moveDay)
              setWhenTime(hhmm(moveTime))
            }}
          >
            Move time · {fmtWhen(moveTime)}
          </button>
        )}
        {[0, 1, 2, 3, 4, 5, 6].map((o) => (
          <button
            key={o}
            role="radio"
            aria-checked={whenDay === o && !atMove}
            className={whenDay === o && !atMove ? 'day on' : 'day'}
            onClick={() => setWhenDay(o)}
          >
            {o === 0 ? 'Today' : o === 1 ? 'Tomorrow' : WEEKDAY.format(new Date(openedAt + o * 86400_000))}
          </button>
        ))}
      </div>
      {whenDay != null && (
        <>
          <label className="field">
            at
            <input type="time" value={whenTime} onChange={(e) => setWhenTime(e.target.value)} />
          </label>
          <p className="hint">A preview from {car ? 'your car' : 'home'} at that time.</p>
        </>
      )}
      <div className="toggle-group">
        <label className="toggle">
          <input type="checkbox" checked={metered} onChange={(e) => setMetered(e.target.checked)} />
          <span className="toggle-text">
            <b>I'm OK with meters</b>
            <small>Free spots still come first</small>
          </span>
        </label>
        {children}
      </div>
      <button
        className="primary big"
        disabled={busy || disabled || (nearMode === 'other' && !near)}
        onClick={() =>
          onPlan({
            mode,
            target: mode === 'target' ? target() : null,
            startAt: startAt(),
            near: nearMode === 'other' ? near : null,
            metered,
          })
        }
      >
        {busy ? 'Planning…' : 'New route'}
      </button>
      {error && <Callout tone="alert" icon={CircleAlert} title={error} />}
    </>
  )
}

/** "HH:MM" in New York, for a time input. */
function hhmm(d: Date): string {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d)
  return p
}
/** How many days from today (in New York) a moment falls, 0 for today. */
function dayOffsetOf(d: Date): number {
  const key = (x: { year: number; month: number; day: number }) => x.year * 10000 + x.month * 100 + x.day
  const target = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d).split('-').map(Number)
  const want = target[0] * 10000 + target[1] * 100 + target[2]
  for (let k = 0; k < 7; k++) if (key(nyDay(new Date(), k)) === want) return k
  return 0
}
