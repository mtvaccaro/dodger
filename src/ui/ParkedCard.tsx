import { Callout } from './Callout.tsx'
import { Bell, BellOff, CalendarCheck, CircleAlert, Flag, Play, Snowflake } from 'lucide-react'
import { useEffect, useState } from 'react'
import { band, fmtScore } from '../engine/grade.ts'
import { nextTicketable, sweepOutlook } from '../engine/runway.ts'
import { rulesAt } from '../engine/stretch.ts'
import type { BlockFace } from '../engine/types.ts'
import type { ParkedCar } from '../store/parking.ts'
import { SCORE_COLOR } from './colors.ts'
import { fmtAgo, fmtRule, fmtTime, fmtWhen } from './format.ts'
import { scheduleInApp } from './notify.ts'
import { ALERT_LABEL, useAlertState } from './useAlertState.ts'
import { leaveSpot, markSuspended, remindersFor } from './parkActions.ts'
import { pushStatus } from './push.ts'
import { AndroidInstall } from './InstallGate.tsx'
import { isStandalone, useCanInstall } from './platform.ts'
import { reportUrl } from './report.ts'
import { takeMovedAction } from './launch.ts'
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
  busy?: boolean
  error?: string | null
  onAlerts: () => void
  /** Replay the Victory Lap for this spot, when it was found on a drive. */
  onLap?: () => void
}

/** The parked car at a glance: where, for how long, the next sweep, and one way forward. */
export function ParkedCard({ car, face, side, onFind, busy, error, onAlerts, onLap }: Props) {
  const cal = useCalendar()
  const alerts = useAlertState(car)
  const canInstall = useCanInstall()
  // Opened from "I moved the car" on a notification: ask about the ticket straight away, once.
  const [asking, setAsking] = useState(takeMovedAction)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  // Without push, reminders are in-app timers; with it, the server sends them.
  useEffect(() => {
    if (pushStatus() !== 'on') scheduleInApp(remindersFor(car))
  }, [car])

  if (asking)
    return (
      <>
        <h2>Did you get a ticket?</h2>
        <p className="hint">This keeps your Zero-Ticket Streak honest.</p>
        <div className="row">
          <button onClick={() => leaveSpot(true)}>Yes, ticketed</button>
          <button className="primary" onClick={() => leaveSpot(false)}>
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
          <h2>
            {face?.name ?? 'Parked'}
            {/* A label, not a control: flat, small, square-cornered. */}
            {car.score != null && (
              <span className="score-tag" title="Spot score">
                <i style={{ background: SCORE_COLOR[band(car.score)] }} />
                {fmtScore(car.score)}
              </span>
            )}
          </h2>
          <p className="hint">
            {face ? `${face.from} → ${face.to}` : car.place}
            {side && ` · ${side} side`}
          </p>
        </div>
        <button
          className={`alert-badge${alerts.summary === 'none' ? ' attention' : ''}`}
          onClick={onAlerts}
          aria-label={`${ALERT_LABEL[alerts.summary]}. Manage reminders`}
        >
          {alerts.summary === 'push' || alerts.summary === 'calendar' ? <Bell size={18} /> : <BellOff size={18} />}
          <span>{ALERT_LABEL[alerts.summary]}</span>
        </button>
      </div>

      {/* The countdown leads; the rule behind it sits under it as labeled facts. */}
      <div className={late ? 'countdown late' : 'countdown'}>
        <span className="eyebrow">{late ? 'Move now' : 'Move in'}</span>
        <span className="countdown-big">
          {late ? 'Ticketable' : car.deadline ? <Runway hours={hoursLeft} /> : '45+ days'}
        </span>
        {/* A long hold looks like a bug unless the reason sits right next to it. */}
        {!late && sweep.skipped.length > 0 && <span className="countdown-why">{skippedWhy(sweep.skipped)}</span>}
        <dl className="countdown-facts">
          {car.deadline && !deadlineIsSweep && (
            <div>
              <dt>{otherRule ? fmtRule(otherRule) : 'Ticketable'}</dt>
              <dd>{fmtWhen(car.deadline)}</dd>
            </div>
          )}
          <div>
            <dt>Street sweeping</dt>
            <dd>
              {sweep.next
                ? `${fmtWhen(sweep.next.start)}–${fmtTime(sweep.next.end)}`
                : face?.disqualified === 'noData'
                  ? 'No sign data. Check the signs.'
                  : face?.disqualified === 'notParking'
                    ? 'No signs on file. Check the signs.'
                  : 'None in 45 days'}
            </dd>
          </div>
          <div>
            <dt>Parked</dt>
            <dd>{fmtAgo(now - car.parkedAt.getTime())} ago</dd>
          </div>
        </dl>
      </div>

      {sweep.skipped.length > 0 && (
        <Callout tone="good" icon={CalendarCheck} title="Sweeping is suspended, so you can stay put">
          No sweeping{' '}
          {sweep.skipped.map((s, i) => (
            <span key={s.start.toISOString()}>
              {i > 0 && (i === sweep.skipped.length - 1 ? ' or ' : ', ')}
              {fmtWhen(s.start)} ({s.reason})
            </span>
          ))}
          .
        </Callout>
      )}
      {showSnowCheck && (
        <Callout tone="warn" icon={Snowflake} title="Tomorrow's sweep might be called off">
          Snow or an emergency can suspend it. Check{' '}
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
        </Callout>
      )}

      {onLap && (
        <button className="ghost small lap-teaser" onClick={onLap}>
          <Play size={18} /> Replay your lap
        </button>
      )}
      {canInstall && !isStandalone() && <AndroidInstall surface="parked_card" />}
      <button className="primary parked-go" onClick={onFind} disabled={busy}>
        {busy ? 'Planning…' : 'Find a spot'}
      </button>
      {error && <Callout tone="alert" icon={CircleAlert} title={error} />}
      <div className="row-between">
        <button className="ghost small" onClick={() => setAsking(true)}>
          I moved the car
        </button>
        <a className="report-link" href={reportUrl(car.place, face?.id ?? car.faceId)}>
          <Flag size={14} /> This looks wrong
        </a>
      </div>
    </>
  )
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' })

/** "2 Fridays skipped for holidays", or "Friday's sweep skipped (Christmas Day)". */
function skippedWhy(skipped: { start: Date; reason: string }[]) {
  const days = [...new Set(skipped.map((s) => WEEKDAY.format(s.start)))]
  if (skipped.length === 1) return `${days[0]}'s sweep skipped (${skipped[0].reason})`
  return days.length === 1
    ? `${skipped.length} ${days[0]}s skipped for holidays`
    : `${skipped.length} sweeps skipped for holidays`
}

/** "5d 11h" with the units set small, so the numbers carry the line. */
function Runway({ hours }: { hours: number }) {
  const h = Math.max(0, hours)
  const d = Math.floor(h / 24)
  const r = Math.round(h % 24)
  if (h < 1)
    return (
      <>
        {Math.max(1, Math.round(h * 60))}
        <small>min</small>
      </>
    )
  return d > 0 ? (
    <>
      {d}
      <small>d</small>
      {r}
      <small>h</small>
    </>
  ) : (
    <>
      {Math.round(h)}
      <small>h</small>
    </>
  )
}
