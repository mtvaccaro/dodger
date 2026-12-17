import { useEffect, useState } from 'react'
import { band, fmtScore } from '../engine/grade.ts'
import { nextTicketable, sweepOutlook } from '../engine/runway.ts'
import { rulesAt } from '../engine/stretch.ts'
import type { BlockFace } from '../engine/types.ts'
import type { ParkedCar } from '../store/parking.ts'
import { useParking } from '../store/parking.ts'
import { BellIcon } from './BellIcon.tsx'
import { SCORE_COLOR } from './colors.ts'
import { fmtAgo, fmtRule, fmtRunway, fmtTime, fmtWhen } from './format.ts'
import { scheduleInApp } from './notify.ts'
import { useAlertState } from './useAlertState.ts'
import { markSuspended, remindersFor } from './parkActions.ts'
import { useCalendar } from './useDataset.ts'

const ASP_X = 'https://x.com/NYCASP'
const ASP_DOT = 'https://www.nyc.gov/dot/asprules'

type Props = {
  car: ParkedCar
  face: BlockFace | undefined
  /** "north side" */
  side: string | null
  /** Start a drive with the usual choices. */
  onFind: () => void
  /** Pick other choices first. */
  onFindOptions: () => void
  busy?: boolean
  error?: string | null
  onAlerts: () => void
}

/** The parked car at a glance: where, for how long, the next sweep, and one way forward. */
export function ParkedCard({ car, face, side, onFind, onFindOptions, busy, error, onAlerts }: Props) {
  const leave = useParking((s) => s.leave)
  const history = useParking((s) => s.history)
  const timed = history.flatMap((m) => (m.searchMinutes != null ? [m.searchMinutes] : []))
  const fastestBefore = timed.length ? Math.min(...timed) : null
  const cal = useCalendar()
  const alerts = useAlertState(car)
  const [asking, setAsking] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => scheduleInApp(remindersFor(car)), [car])

  if (asking)
    return (
      <>
        <h2>Did you get a ticket?</h2>
        <p className="hint">This keeps your Zero-Ticket Streak honest.</p>
        <div className="row">
          <button onClick={() => leave(true)}>Yes, ticketed</button>
          <button className="primary" onClick={() => leave(false)}>
            No ticket
          </button>
        </div>
        <button className="ghost small" onClick={() => setAsking(false)}>
          Back
        </button>
      </>
    )

  const rules = face ? (car.alongM == null ? face.rules : rulesAt(face.rules, car.alongM)) : []
  const sweep = sweepOutlook(rules, new Date(now), cal)
  const hoursLeft = car.deadline ? (car.deadline.getTime() - now) / 3600_000 : Infinity
  const late = hoursLeft <= 0
  const deadlineIsSweep = !!car.deadline && !!sweep.next && car.deadline.getTime() === sweep.next.start.getTime()
  // The rule behind the deadline, when it isn't the sweep.
  const due = car.deadline && !deadlineIsSweep ? nextTicketable(rules, new Date(now), cal) : null
  const otherRule = due && due.at.getTime() === car.deadline!.getTime() ? due.rule : undefined
  // Snow suspensions are announced the evening before or early that morning.
  const showSnowCheck = car.deadline && hoursLeft < 14 && !late && car.deadlineKind === 'cleaning'

  return (
    <>
      <div className="card-head">
        <div>
          <h2>🚗 {face?.name ?? 'Parked'}</h2>
          <p className="hint">
            {face ? `${face.from} → ${face.to}` : car.place}
            {side && ` · ${side} side`}
          </p>
        </div>
        {car.score != null && (
          <span className="grade" style={{ background: SCORE_COLOR[band(car.score)] }} title="Spot score">
            {fmtScore(car.score)}
          </span>
        )}
        <button
          className={`icon-btn${alerts.on && !alerts.delivered ? ' attention' : ''}`}
          onClick={onAlerts}
          aria-label={alerts.on ? 'Alerts on. Manage alerts' : 'Alerts off. Manage alerts'}
        >
          <BellIcon off={!alerts.on} />
        </button>
      </div>

      <dl className="facts">
        <div>
          <dt>Parked</dt>
          <dd>
            {fmtAgo(now - car.parkedAt.getTime())} <small>since {fmtWhen(car.parkedAt)}</small>
          </dd>
        </div>
        {car.searchMinutes != null && (
          <div>
            <dt>Found in</dt>
            <dd>
              {car.searchMinutes} min{' '}
              {fastestBefore != null && car.searchMinutes < fastestBefore && <small>🏁 your fastest yet</small>}
            </dd>
          </div>
        )}
        <div>
          <dt>Street sweeping</dt>
          <dd className={late && deadlineIsSweep ? 'warn' : ''}>
            {sweep.next ? (
              <>
                {fmtWhen(sweep.next.start)}–{fmtTime(sweep.next.end)}
                <small>
                  {' '}
                  ·{' '}
                  {late && deadlineIsSweep
                    ? 'move now'
                    : `in ${fmtRunway((sweep.next.start.getTime() - now) / 3600_000)}`}
                </small>
              </>
            ) : face?.disqualified === 'noData' ? (
              'No sign data for this curb. Check the signs.'
            ) : (
              'None in the next 45 days'
            )}
          </dd>
        </div>
        {car.deadline && !deadlineIsSweep && (
          <div>
            <dt>Move by</dt>
            <dd className="warn">
              {late ? `Ticketable since ${fmtWhen(car.deadline)}` : fmtWhen(car.deadline)}
              {otherRule && <small> · {fmtRule(otherRule)}</small>}
            </dd>
          </div>
        )}
      </dl>

      {sweep.skipped.length > 0 && (
        <p className="note">
          No sweeping{' '}
          {sweep.skipped.map((s, i) => (
            <span key={s.start.toISOString()}>
              {i > 0 && (i === sweep.skipped.length - 1 ? ' or ' : ', ')}
              {fmtWhen(s.start)} ({s.reason})
            </span>
          ))}
          : alternate side parking is suspended, so you can stay put.
        </p>
      )}
      {showSnowCheck && (
        <div className="banner">
          Snow or an emergency can call off tomorrow's sweep. Check{' '}
          <a href={ASP_X} target="_blank" rel="noreferrer">
            @NYCASP
          </a>{' '}
          or{' '}
          <a href={ASP_DOT} target="_blank" rel="noreferrer">
            NYC DOT
          </a>
          .
          {face && (
            <button className="ghost small" onClick={() => markSuspended(car, face)}>
              It's suspended. Update my spot
            </button>
          )}
        </div>
      )}

      <button className="primary big" onClick={onFind} disabled={busy}>
        {busy ? 'Planning…' : 'Find a spot'}
      </button>
      {error && <p className="warn">{error}</p>}
      <button className="ghost small" onClick={onFindOptions}>
        Other options (park near somewhere else, good until…, later)
      </button>
      <button className="ghost small" onClick={() => setAsking(true)}>
        I moved the car
      </button>
    </>
  )
}
