import { useState, type ReactNode } from 'react'
import { nyDay, nyInstant } from '../engine/time.ts'
import type { LngLat } from '../engine/geo.ts'
import type { ParkedCar } from '../store/parking.ts'
import { fmtWhen } from './format.ts'
import type { RouteMode } from './planner.ts'

export type FindRequest = {
  mode: RouteMode
  target: Date | null
  atMoveTime: boolean
  /** Park near this instead of home. */
  near?: LngLat | null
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
  /** Show the options unfolded (opened on purpose from the parked card). */
  optionsOpen?: boolean
}

const GOALS: { mode: RouteMode; title: string; hint: string }[] = [
  { mode: 'max', title: 'Longest stay', hint: 'The spot that stays legal longest, even if the walk is longer.' },
  { mode: 'quick', title: 'Close to home', hint: 'The closest spot that’s good for at least a day.' },
  { mode: 'target', title: 'Good until…', hint: 'The closest spot that’s legal until the day you pick.' },
]

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' })

/** What to optimize the drive for, and when it starts. */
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
  optionsOpen,
}: Props) {
  const [mode, setMode] = useState<RouteMode>('max')
  const [dayOffset, setDayOffset] = useState(2)
  const [time, setTime] = useState('09:00')
  const [atMoveTime, setAtMoveTime] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const moveTime = car?.deadline ? new Date(car.deadline.getTime() - 45 * 60_000) : null
  const canWait = !!moveTime && moveTime.getTime() > openedAt + 30 * 60_000

  const target = () => {
    const d = nyDay(new Date(), dayOffset)
    const [h, m] = time.split(':').map(Number)
    return nyInstant(d.year, d.month, d.day, h * 60 + m)
  }

  const summary = [
    nearMode === 'other' ? 'Somewhere else' : 'Near home',
    GOALS.find((g) => g.mode === mode)!.title,
    canWait && atMoveTime ? fmtWhen(moveTime) : 'Now',
  ].join(' · ')

  return (
    <>
      <div className="step-title">
        <h2>Find a spot</h2>
        {onBack && (
          <button className="ghost small" onClick={onBack}>
            Back
          </button>
        )}
      </div>
      <button
        className="primary big"
        disabled={busy || disabled || (nearMode === 'other' && !near)}
        onClick={() =>
          onPlan({
            mode,
            target: mode === 'target' ? target() : null,
            atMoveTime: canWait && atMoveTime,
            near: nearMode === 'other' ? near : null,
          })
        }
      >
        {busy ? 'Planning…' : 'Start driving'}
      </button>
      {error && <p className="warn">{error}</p>}
      <details className="find-options" open={optionsOpen}>
        <summary>{summary}</summary>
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
          <p className={near ? 'hint' : 'note'}>
            {near ? '📍 Set. Tap the map again to move it.' : 'Tap the map where you’re headed.'}
          </p>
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
              <b>{g.title}</b>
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
        {canWait && (
          <>
            <p className="label">When are you driving?</p>
            <div className="segmented" role="radiogroup" aria-label="When are you driving?">
              <button
                role="radio"
                aria-checked={!atMoveTime}
                className={!atMoveTime ? 'on' : ''}
                onClick={() => setAtMoveTime(false)}
              >
                Now
              </button>
              <button
                role="radio"
                aria-checked={atMoveTime}
                className={atMoveTime ? 'on' : ''}
                onClick={() => setAtMoveTime(true)}
              >
                {fmtWhen(moveTime)}
              </button>
            </div>
            {atMoveTime && <p className="hint">A preview from your car, 45 min before you have to move.</p>}
          </>
        )}
        {children}
      </details>
    </>
  )
}
