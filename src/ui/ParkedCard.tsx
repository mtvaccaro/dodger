import { Callout } from './Callout.tsx'
import {
  Bell,
  BellOff,
  CalendarCheck,
  Car,
  ChevronRight,
  CircleAlert,
  Flag,
  House,
  Loader2,
  Snowflake,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { band, fmtScore } from '../engine/grade.ts'
import { nextTicketable, sweepOutlook } from '../engine/runway.ts'
import { rulesAt } from '../engine/stretch.ts'
import type { BlockFace, Dataset } from '../engine/types.ts'
import type { LngLat } from '../engine/geo.ts'
import type { ParkedCar } from '../store/parking.ts'
import { BRAND, SCORE_COLOR } from './colors.ts'
import { fmtAgo, fmtRule, fmtTime, fmtWhen, fmtWhenShort } from './format.ts'
import { scheduleInApp } from './notify.ts'
import { ALERT_LABEL, useAlertState } from './useAlertState.ts'
import { leaveSpot, markSuspended, remindersFor, unmarkSuspended } from './parkActions.ts'
import { pushStatus, useSyncing } from './push.ts'
import { AndroidInstall } from './InstallGate.tsx'
import { isStandalone, useCanInstall } from './platform.ts'
import { ReportSheet } from './ReportSheet.tsx'
import { takeMovedAction } from './launch.ts'
import { useCalendar } from './useDataset.ts'
import { usePrefs } from '../store/prefs.ts'

const ASP_X = 'https://x.com/NYCASP'
const ASP_DOT = 'https://www.nyc.gov/dot/asprules'

type Props = {
  car: ParkedCar
  /** For the small map of the spot. */
  ds: Dataset | null
  face: BlockFace | undefined
  /** "north side" */
  side: string | null
  /** Start a drive with the usual choices. */
  onFind: () => void
  busy?: boolean
  error?: string | null
  onAlerts: () => void
  /** Show the spot on the full map. */
  onMap: () => void
}

/** Home while parked: how long the car is good for, whether reminders will come, the spot, and one thing to do. */
export function ParkedCard({ car, ds, face, side, onFind, busy, error, onAlerts, onMap }: Props) {
  const cal = useCalendar()
  const home = usePrefs((p) => p.home)
  const marked = usePrefs((p) => p.calendarEdits.addSuspensions)
  const [confirmSnow, setConfirmSnow] = useState(false)
  const alerts = useAlertState(car)
  const syncing = useSyncing()
  const canInstall = useCanInstall()
  // Opened from "Moved the car" on a notification: ask about the ticket straight away, once.
  const [asking, setAsking] = useState(takeMovedAction)
  const [now, setNow] = useState(() => Date.now())
  const [reporting, setReporting] = useState(false)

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
  const minutesLeft = car.deadline ? (car.deadline.getTime() - now) / 60_000 : Infinity
  // The page follows the clock: calm until the last 45 minutes, then the move is the thing to do.
  const stage: Stage = minutesLeft <= 0 ? 'late' : minutesLeft <= DUE_MINUTES ? 'due' : 'calm'
  const deadlineIsSweep = !!car.deadline && !!sweep.next && car.deadline.getTime() === sweep.next.start.getTime()
  // The rule behind the deadline, when it isn't the sweep.
  const due = car.deadline && !deadlineIsSweep ? nextTicketable(rules, new Date(now), cal) : null
  const otherRule = due && due.at.getTime() === car.deadline!.getTime() ? due.rule : undefined
  const ruleName =
    deadlineIsSweep || car.deadlineKind === 'cleaning' ? 'Sweeping' : otherRule ? fmtRule(otherRule) : 'The next rule'
  // Snow suspensions are announced the evening before or early that morning.
  const showSnowCheck = car.deadline && minutesLeft < 14 * 60 && stage !== 'late' && car.deadlineKind === 'cleaning'
  // Days the driver marked as suspended that haven't passed yet, so a mistaken tap can be taken back.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now))
  const markedDays = (marked ?? []).filter((d) => d >= today).sort()
  const next = alerts.delivered ? remindersFor(car).find((r) => r.at.getTime() > now) : undefined

  const hero =
    stage === 'late' ? (
      <div className="move-hero late">
        <span className="move-label">Move now</span>
        <span className="move-big">Ticketable</span>
        <p>
          {ruleName} started {fmtTime(car.deadline!)}.
        </p>
      </div>
    ) : stage === 'due' ? (
      <div className="move-hero due">
        <span className="move-label">Move in</span>
        <span className="move-big">
          {Math.max(1, Math.ceil(minutesLeft))}
          <small>min</small>
        </span>
        <p>
          {ruleName} starts {fmtTime(car.deadline!)}.
        </p>
      </div>
    ) : car.deadline ? (
      <div className="move-hero">
        <span className="move-label">Good until</span>
        <span className="move-big">{fmtWhenShort(car.deadline, new Date(now))}</span>
        <p>
          {sweep.skipped.length > 0 ? (
            <span className="move-why">{skippedWhy(sweep.skipped)}</span>
          ) : (
            <>
              Good for <Runway hours={minutesLeft / 60} />
              {!deadlineIsSweep && otherRule && ` · then ${fmtRule(otherRule)}`}
            </>
          )}
        </p>
      </div>
    ) : (
      <div className="move-hero">
        <span className="move-label">Good for</span>
        <span className="move-big">45+ days</span>
        <p>
          {face?.disqualified === 'noData'
            ? 'No sign data for this block. Check the signs.'
            : face?.disqualified === 'notParking'
              ? 'No signs on file for this block. Check the signs.'
              : 'No sweeping in the next 45 days.'}
        </p>
      </div>
    )

  // Find a spot leads; it turns yellow once the move is due.
  const urgent = stage !== 'calm'
  const spotCard = (
    <section className="spot-card" aria-label="Your car">
      <button className="spot-card-main" onClick={onMap} aria-label={`${face?.name ?? 'Your spot'}. Show on the map`}>
        {ds && face && (
          <SpotMap ds={ds} face={face} at={car.at} home={home} color={CURB_COLOR[stage]} dashed={stage === 'late'} />
        )}
        <span className="spot-card-text">
          <span className="spot-card-title">
            <b>
              {face?.name ?? car.place}
              {side && `, ${side} side`}
            </b>
            {/* A label, not a control: flat, small, square-cornered. */}
            {car.score != null && (
              <span className="score-tag" title="Spot score">
                <i style={{ background: SCORE_COLOR[band(car.score)] }} />
                {fmtScore(car.score)}
              </span>
            )}
          </span>
          <span>
            {face ? `${face.from} → ${face.to}` : 'Parked'}
            {' · '}
            {sweep.next
              ? `sweeping ${fmtWhenShort(sweep.next.start, new Date(now))}–${fmtTime(sweep.next.end)}`
              : `parked ${fmtAgo(now - car.parkedAt.getTime())} ago`}
          </span>
        </span>
        <ChevronRight size={18} />
      </button>
      <div className="spot-card-actions">
        {error && <Callout tone="alert" icon={CircleAlert} title={error} />}
        <button className={urgent ? 'primary big signal' : 'primary big'} onClick={onFind} disabled={busy}>
          {busy ? 'Planning…' : 'Find a spot'}
        </button>
        <div className="spot-card-more">
          <button className="ghost" onClick={() => setAsking(true)}>
            Moved the car
          </button>
          <button className="ghost report-link" onClick={() => setReporting(true)}>
            <Flag size={14} /> This looks wrong
          </button>
        </div>
      </div>
    </section>
  )
  return (
    <>
      {hero}
      {/* Due or late, the car and Find a spot come straight after the time, before the snow check and reminders, so
          the move is on screen without scrolling. */}
      {urgent && spotCard}

      {sweep.skipped.length > 0 && stage === 'calm' && (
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
      {markedDays.length > 0 && (
        <Callout tone="warn" icon={Snowflake} title={`You marked ${markedDays.map(fmtDay).join(' and ')} as suspended`}>
          Dodger skips that sweep.
          <div>
            {markedDays.map((d) => (
              <button key={d} className="ghost small" onClick={() => void unmarkSuspended(car, face, d)}>
                Undo{markedDays.length > 1 ? ` ${fmtDay(d)}` : ''}
              </button>
            ))}
          </div>
        </Callout>
      )}
      {showSnowCheck && !markedDays.length && (
        <Callout tone="warn" icon={Snowflake} title="Snow day? The sweep may be off">
          Check{' '}
          <a href={ASP_X} target="_blank" rel="noreferrer">
            @NYCASP
          </a>{' '}
          or{' '}
          <a href={ASP_DOT} target="_blank" rel="noreferrer">
            NYC DOT
          </a>
          .
          {face &&
            (confirmSnow ? (
              <div>
                <p>Only if @NYCASP says {WEEKDAY.format(car.deadline!)}’s sweep is off. Dodger then skips it.</p>
                <button
                  className="ghost small"
                  onClick={() => {
                    setConfirmSnow(false)
                    void markSuspended(car, face)
                  }}
                >
                  Yes, it’s off
                </button>{' '}
                <button className="ghost small" onClick={() => setConfirmSnow(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <div>
                <button className="ghost small" onClick={() => setConfirmSnow(true)}>
                  It’s suspended
                </button>
              </div>
            ))}
        </Callout>
      )}

      {alerts.summary !== 'nothing' && syncing && !alerts.delivered ? (
        <div className="home-line" role="status">
          <span className="home-line-icon">
            <Loader2 size={20} className="spin" aria-hidden />
          </span>
          <span className="home-line-text">
            <b>Setting up reminders…</b>
          </span>
        </div>
      ) : (
        alerts.summary !== 'nothing' && (
          <button
            className={`home-line${alerts.delivered ? '' : ' off'}`}
            onClick={onAlerts}
            aria-label={`${alerts.delivered ? ALERT_LABEL[alerts.summary] : 'Reminders off'}. Manage reminders`}
          >
            <span className="home-line-icon">{alerts.delivered ? <Bell size={20} /> : <BellOff size={20} />}</span>
            <span className="home-line-text">
              <b>{alerts.delivered ? ALERT_LABEL[alerts.summary] : 'Reminders off'}</b>
              <span>
                {alerts.delivered
                  ? next
                    ? `Next ${fmtWhenShort(next.at, new Date(now))}`
                    : 'None left before this move'
                  : 'Nothing will remind you to move'}
              </span>
            </span>
            {alerts.delivered ? <ChevronRight size={18} /> : <span className="home-line-pill">Turn on</span>}
          </button>
        )
      )}

      {!urgent && spotCard}

      <div className="home-grow" />
      {canInstall && !isStandalone() && <AndroidInstall surface="parked_card" />}
      {reporting && (
        <ReportSheet place={car.place} faceId={face?.id ?? car.faceId} onClose={() => setReporting(false)} />
      )}
    </>
  )
}

type Stage = 'calm' | 'due' | 'late'
/** Minutes before the deadline when Find a spot takes over as the main button. */
const DUE_MINUTES = 45
const CURB_COLOR: Record<Stage, string> = { calm: BRAND.legal, due: BRAND.warning, late: BRAND.sweep }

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

const SPOT_W = 320
const SPOT_H = 120
/** Meters per pixel in the spot's small map at its closest: about three blocks across. */
const SPOT_M = 1.2
/** Room kept around the car and home, in pixels. */
const SPOT_PAD = 32

/**
 * A small north-up map of the streets around the car, drawn from the dataset so it works offline. With home set, it
 * zooms out to show both, so the walk home reads at a glance.
 */
function SpotMap({
  ds,
  face,
  at,
  home,
  color,
  dashed,
}: {
  ds: Dataset
  face: BlockFace
  at: LngLat
  home: LngLat | null
  color: string
  /** Past the move time: a sweep is drawn dashed. */
  dashed: boolean
}) {
  const drawn = useMemo(() => {
    const both = home ? [at, home] : [at]
    const mid: LngLat = [
      (Math.min(...both.map((p) => p[0])) + Math.max(...both.map((p) => p[0]))) / 2,
      (Math.min(...both.map((p) => p[1])) + Math.max(...both.map((p) => p[1]))) / 2,
    ]
    // Meters across and up between the two, and the scale that fits them inside the padding.
    const dx = home ? Math.abs(home[0] - at[0]) * 84_300 : 0
    const dy = home ? Math.abs(home[1] - at[1]) * 110_540 : 0
    const m = Math.max(SPOT_M, dx / (SPOT_W - 2 * SPOT_PAD), dy / (SPOT_H - 2 * SPOT_PAD))
    const kx = 84_300 / m
    const ky = 110_540 / m
    const proj = ([lng, lat]: LngLat): [number, number] => [
      SPOT_W / 2 + (lng - mid[0]) * kx,
      SPOT_H / 2 - (lat - mid[1]) * ky,
    ]
    const inView = ([x, y]: [number, number]) => x > -60 && x < SPOT_W + 60 && y > -60 && y < SPOT_H + 60
    const line = (pts: [number, number][]) =>
      pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
    const streets: string[] = []
    for (const sg of ds.segments) {
      const pts = sg.nodes.map((n) => proj(ds.nodes[n]))
      if (pts.some(inView)) streets.push(line(pts))
    }
    // The car's curb, set off the centerline toward its side of the street.
    const pts = ds.segments[face.segment].nodes.map((n) => proj(ds.nodes[n]))
    const [ax, ay] = pts[0]
    const [bx, by] = pts.at(-1)!
    const len = Math.hypot(bx - ax, by - ay) || 1
    const k = (face.side === 'L' ? 1 : -1) * 5
    const [ox, oy] = [((by - ay) / len) * k, (-(bx - ax) / len) * k]
    const curb = line(pts.map(([x, y]) => [x + ox, y + oy]))
    return { streets, curb, car: proj(at), home: home ? proj(home) : null, thin: m > SPOT_M * 1.5 }
  }, [ds, face, at, home])
  return (
    <svg className="spot-map" viewBox={`0 0 ${SPOT_W} ${SPOT_H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      {drawn.streets.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke="#222"
          strokeWidth={drawn.thin ? 5 : 9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      <path
        d={drawn.curb}
        fill="none"
        stroke={color}
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray={dashed ? '8 9' : undefined}
      />
      {drawn.home && (
        <g transform={`translate(${drawn.home[0]} ${drawn.home[1]})`}>
          <circle r={12} fill="#fff" stroke="#000" strokeWidth={3} />
          <House x={-7} y={-7} size={14} color="#000" strokeWidth={2.4} />
        </g>
      )}
      <g transform={`translate(${drawn.car[0]} ${drawn.car[1]})`}>
        <circle r={14} fill="#ffd60a" stroke="#000" strokeWidth={3} />
        <Car x={-8} y={-8} size={16} color="#000" strokeWidth={2.4} />
      </g>
    </svg>
  )
}

/** "Mon, Dec 21" for a YYYY-MM-DD day. */
function fmtDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d, 12)),
  )
}
