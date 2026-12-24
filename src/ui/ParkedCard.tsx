import { CAR_CURB_COLOR, carStage } from './carStage.ts'
import { Callout } from './Callout.tsx'
import { Bell, BellOff, Camera, ChevronRight, CircleAlert, Clock, Flag, Loader2, Plane } from 'lucide-react'
import { useEffect, useState } from 'react'
import { nextTicketable, sweepOutlook } from '../engine/runway.ts'
import { rulesAt } from '../engine/stretch.ts'
import type { BlockFace, Dataset } from '../engine/types.ts'
import type { ParkedCar } from '../store/parking.ts'
import { BRAND } from './colors.ts'
import { Button } from './Button.tsx'
import { ScoreBadge } from './ScoreBadge.tsx'
import { ScreenHeader } from './ScreenHeader.tsx'
import {
  blockSpan,
  durationParts,
  fmtAgo,
  fmtBestWindow,
  fmtMoveTime,
  fmtMoveTimeParts,
  fmtRule,
  fmtTime,
  fmtTripDates,
  fmtWalk,
} from './format.ts'
import { SpotMap } from './SpotMap.tsx'
import { scheduleInApp } from './notify.ts'
import { ALERT_LABEL, useAlertState } from './useAlertState.ts'
import { leaveSpot, remindersFor, syncReminders, unmarkSuspended } from './parkActions.ts'
import { pushStatus, useSyncing } from './push.ts'
import { AndroidInstall } from './InstallGate.tsx'
import { isStandalone, useCanInstall } from './platform.ts'
import { ReportSheet } from './ReportSheet.tsx'
import { SignPhoto } from './SignPhoto.tsx'
import { takeMovedAction } from './launch.ts'
import { answerCarMoved, useCarMovedAsk } from './carMoved.ts'
import type { MovedReason } from '../engine/carMoved.ts'
import { useCalendar } from './useDataset.ts'
import { usePrefs } from '../store/prefs.ts'
import { carCoversTrip, tripSpan } from '../engine/trip.ts'
import { track } from './analytics.ts'
import { bestMoveOf, currentTrip, refreshBestMove } from './moveWindow.ts'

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
  /** Walk from the spot to home as it's set now; null without home or before walk times are worked out. */
  walkMinutes?: number | null
  /** Open the trip screen (trip mode). */
  onTrip: () => void
}

/** Home while parked: how long the car is good for, whether reminders will come, the spot, and one thing to do. */
export function ParkedCard({ car, ds, face, side, onFind, busy, error, onAlerts, onMap, walkMinutes, onTrip }: Props) {
  const cal = useCalendar()
  const home = usePrefs((p) => p.home)
  const marked = usePrefs((p) => p.calendarEdits.addSuspensions)
  const alerts = useAlertState(car)
  // Suspensions come from Dodger's calendar, never from the driver. Days marked with the old "It’s suspended"
  // button are dropped and the move time worked out again.
  useEffect(() => {
    if (!face || !marked?.length) return
    void unmarkSuspended(car, face, marked[0])
  }, [marked, car, face])
  const syncing = useSyncing()
  const canInstall = useCanInstall()
  // Opened from "Moved the car" on a notification: ask about the ticket straight away, once.
  const [asking, setAsking] = useState(takeMovedAction)
  const [now, setNow] = useState(() => Date.now())
  const [reporting, setReporting] = useState(false)
  const [showPhoto, setShowPhoto] = useState(false)
  // Something says the car left while Dodger was closed (carMoved.ts): ask before anything else.
  const movedAsk = useCarMovedAsk(car)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  // Without push, reminders are in-app timers; with it, the server sends them.
  useEffect(() => {
    if (pushStatus() !== 'on') scheduleInApp(remindersFor(car))
  }, [car])
  // The best time to move, worked out once per move time (and home, and walk). A new one moves the evening reminder.
  const zones = usePrefs((p) => p.zones)
  const expandRed = usePrefs((p) => p.expandRed)
  useEffect(() => {
    void refreshBestMove(car).then((changed) => changed && syncReminders())
  }, [car, home, zones, expandRed])
  const shownBest = car.bestMove?.start
  useEffect(() => {
    const b = bestMoveOf(car)
    if (b && car.deadline && carStage(car.deadline, Date.now()) === 'calm')
      track('best_move_shown', { lead_hours: Math.round((car.deadline.getTime() - b.start.getTime()) / 3600_000) })
    // Once per window found for this car.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [car.id, shownBest])
  const trip = currentTrip({ trip: usePrefs((p) => p.trip) }, new Date(now))

  // The car stays in view while Dodger asks about it.
  const carMap =
    ds && face ? (
      <div className="spot-card">
        <SpotMap
          ds={ds}
          face={face}
          at={car.at}
          home={home}
          walkText={walkMinutes != null && Number.isFinite(walkMinutes) ? fmtWalk(walkMinutes) : 'Home'}
          color={BRAND.unknown}
          dashed={false}
        />
      </div>
    ) : null

  if (movedAsk && !asking)
    return (
      <>
        <h2>Did you move the car?</h2>
        <p className="hint">{movedWhy(movedAsk, car.street ?? face?.name ?? null, car.deadline, new Date(now))}</p>
        {carMap}
        <div className="stack">
          <Button variant="primary" size="lg" onClick={() => setAsking(true)}>
            Moved the car
          </Button>
          <Button onClick={() => answerCarMoved(false)}>It’s still there</Button>
        </div>
        <p className="hint small">Moved the car stops this spot’s reminders.</p>
      </>
    )

  // Answered only once the ticket question is: Back from it goes back to "Did you move the car?".
  const leave = (ticket: boolean) => {
    if (movedAsk) answerCarMoved(true)
    leaveSpot(ticket)
  }
  if (asking)
    return (
      <>
        <ScreenHeader title="Did you get a ticket?" onBack={() => setAsking(false)} />
        {carMap}
        <div className="stack">
          <Button variant="primary" size="lg" onClick={() => leave(false)}>
            No ticket
          </Button>
          <Button onClick={() => leave(true)}>Yes, ticketed</Button>
        </div>
      </>
    )

  const rules = face ? (car.alongM == null ? face.rules : rulesAt(face.rules, car.alongM)) : []
  const sweep = sweepOutlook(rules, new Date(now), cal)
  const minutesLeft = car.deadline ? (car.deadline.getTime() - now) / 60_000 : Infinity
  // The page follows the clock: calm until the last 45 minutes, then the move is the thing to do.
  const stage = carStage(car.deadline, now)
  const deadlineIsSweep = !!car.deadline && !!sweep.next && car.deadline.getTime() === sweep.next.start.getTime()
  // The rule behind the deadline, when it isn't the sweep.
  const due = car.deadline && !deadlineIsSweep ? nextTicketable(rules, new Date(now), cal) : null
  const otherRule = due && due.at.getTime() === car.deadline!.getTime() ? due.rule : undefined
  const ruleName =
    deadlineIsSweep || car.deadlineKind === 'cleaning' ? 'Sweeping' : otherRule ? fmtRule(otherRule) : 'The next rule'
  const next = alerts.delivered ? remindersFor(car).find((r) => r.at.getTime() > now) : undefined

  // A spot on a block side with no rules on file (or no signs at all): Dodger has no move time to give.
  const noSweep = !!(face?.noSweep || car.noSweep)
  const noRules =
    !car.deadline && (!!car.noRules || face?.disqualified === 'noData' || face?.disqualified === 'notParking')
  // When blocks near home finish their sweep and last well past the move time (moveWindow.ts), inside the move time's
  // card. Calm only: due or late, the move is now.
  const best = stage === 'calm' ? bestMoveOf(car, new Date(now)) : null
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
        <MoveBig at={car.deadline} now={now} />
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
        {best && (
          <div className="move-best">
            <Clock size={20} aria-hidden />
            <span>
              <b>Best time to move: {fmtBestWindow(best, new Date(now))}</b>
              <span>
                {best.start.getTime() <= now
                  ? 'Blocks near home just got swept.'
                  : 'Blocks near home finish their sweep then.'}{' '}
                Good {best.goodUntil ? `until ${fmtMoveTime(best.goodUntil, new Date(now))}` : 'for 45+ days'}.
              </span>
            </span>
          </div>
        )}
      </div>
    ) : noRules ? (
      // Nothing on file to work a move time out from: say that, rather than a 45-day stay.
      <div className="move-hero unknown">
        <span className="move-label">Move time</span>
        <span className="move-big">Unknown</span>
        <p>
          {face?.disqualified !== 'notParking'
            ? 'No rules on file for this block. Check the sign. No reminders for this spot.'
            : 'No signs on file, and it may not be a place to park. Check the sign. No reminders for this spot.'}
        </p>
      </div>
    ) : (
      <div className="move-hero">
        <span className="move-label">{noSweep ? 'Move time' : 'Good for'}</span>
        <span className="move-big">{noSweep ? 'No sweeping' : '45+ days'}</span>
        <p>{noSweep ? 'Park as long as the posted signs allow, up to 7 days.' : 'No sweeping in the next 45 days.'}</p>
      </div>
    )

  // Find a spot leads; it turns yellow once the move is due.
  const urgent = stage !== 'calm'
  const spotCard = (
    <section className="spot-card" aria-label="Your car">
      <button className="spot-card-main" onClick={onMap} aria-label={`${face?.name ?? 'Your spot'}. Show on the map`}>
        {ds && face && (
          <SpotMap
            ds={ds}
            face={face}
            at={car.at}
            home={home}
            walkText={walkMinutes != null && Number.isFinite(walkMinutes) ? fmtWalk(walkMinutes) : 'Home'}
            color={noRules ? BRAND.unknown : CAR_CURB_COLOR[stage]}
            dashed={stage === 'late'}
          />
        )}
        <span className="spot-card-text">
          <span className="spot-card-title">
            <b>
              {face?.name ?? car.place}
              {side && `, ${side} side`}
            </b>
            {/* A label, not a control: flat, small, square-cornered. */}
            {/* No move time means no stay to score. */}
            {car.score != null && !noRules && <ScoreBadge score={car.score} />}
          </span>
          <span>
            {(face && blockSpan(face)) || 'Parked'}
            {' · '}
            {sweep.next
              ? `sweeping ${fmtMoveTime(sweep.next.start, new Date(now))}–${fmtTime(sweep.next.end)}`
              : `parked ${fmtAgo(now - car.parkedAt.getTime())} ago`}
          </span>
        </span>
        <ChevronRight size={18} />
      </button>
      <div className="spot-card-actions">
        {error && <Callout tone="alert" icon={CircleAlert} title={error} />}
        <Button variant="primary" tone={urgent ? 'signal' : 'default'} size="lg" onClick={onFind} disabled={busy}>
          {busy ? 'Planning…' : 'Find a spot'}
        </Button>
        <div className="spot-card-more">
          <Button variant="quiet" onClick={() => setAsking(true)}>
            Moved the car
          </Button>
          {car.hasPhoto && (
            <Button variant="icon" aria-label="Sign photo" title="Sign photo" onClick={() => setShowPhoto(true)}>
              <Camera size={18} />
            </Button>
          )}
          <Button variant="quiet" onClick={() => setReporting(true)}>
            <Flag size={16} /> This looks wrong
          </Button>
        </div>
        {showPhoto && <SignPhoto carId={car.id} onClose={() => setShowPhoto(false)} />}
      </div>
    </section>
  )
  // Going away: whether the spot lasts the trip (trip mode). Opens the trip screen.
  const span = trip ? tripSpan(trip, new Date(now)) : null
  const tripShort = !!span && !noRules && !carCoversTrip(car.deadline, span.back)
  const tripLine = (
    <button className={`home-line${tripShort ? ' off' : ''}`} onClick={onTrip}>
      <span className="home-line-icon">
        <Plane size={20} aria-hidden />
      </span>
      <span className="home-line-text">
        <b>{trip ? `Away ${fmtTripDates(trip)}` : 'Going away?'}</b>
        <span>
          {!trip
            ? 'Check your spot lasts the trip'
            : noRules
              ? 'No rules on file here. Check the sign'
              : tripShort
                ? `Your spot runs out ${fmtMoveTime(car.deadline!, new Date(now))}`
                : 'Your spot is good through the trip'}
        </span>
      </span>
      <ChevronRight size={18} />
    </button>
  )

  // Every reminder's time has passed (parked in a sweep that's on now, say): there's nothing to turn on.
  const noneLeft = !alerts.delivered && alerts.on && !alerts.pending
  const label = alerts.delivered ? ALERT_LABEL[alerts.summary] : noneLeft ? 'No reminders left' : 'Reminders off'
  return (
    <>
      {hero}
      {/* Due or late, the car and Find a spot come straight after the time, before the reminders, so
          the move is on screen without scrolling. */}
      {urgent && spotCard}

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
            className={`home-line${alerts.delivered || noneLeft ? '' : ' off'}`}
            onClick={onAlerts}
            aria-label={`${label}. Manage reminders`}
          >
            <span className="home-line-icon">{alerts.delivered ? <Bell size={20} /> : <BellOff size={20} />}</span>
            <span className="home-line-text">
              <b>{label}</b>
              <span>
                {alerts.delivered
                  ? next
                    ? `Next ${fmtMoveTime(next.at, new Date(now))}`
                    : 'None left before this move'
                  : noneLeft
                    ? 'It’s time to move'
                    : 'Nothing will remind you to move'}
              </span>
            </span>
            {alerts.delivered || noneLeft ? (
              <ChevronRight size={18} />
            ) : (
              <span className="home-line-pill">Turn on</span>
            )}
          </button>
        )
      )}

      {!urgent && spotCard}
      {tripLine}

      <div className="home-grow" />
      {canInstall && !isStandalone() && <AndroidInstall surface="parked_card" />}
      {reporting && (
        <ReportSheet place={car.place} faceId={face?.id ?? car.faceId} onClose={() => setReporting(false)} />
      )}
    </>
  )
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' })

/**
 * "Friday's sweep skipped (Christmas Day)", "Monday's sweep skipped" when the city gave no reason, "2 Fridays skipped
 * for holidays" or "2 sweeps skipped" when snow or an unnamed suspension is among them.
 */
function skippedWhy(skipped: { start: Date; reason: string }[]) {
  const days = [...new Set(skipped.map((s) => WEEKDAY.format(s.start)))]
  const named = (r: string) => r !== 'Suspended'
  if (skipped.length === 1)
    return `${days[0]}'s sweep skipped${named(skipped[0].reason) ? ` (${skipped[0].reason})` : ''}`
  const holidays = skipped.every((s) => named(s.reason) && s.reason !== 'snow') ? ' for holidays' : ''
  return days.length === 1
    ? `${skipped.length} ${days[0]}s skipped${holidays}`
    : `${skipped.length} sweeps skipped${holidays}`
}

/** "5d 11h" with the units set small, so the numbers carry the line. */
function Runway({ hours }: { hours: number }) {
  return (
    <span className="duration">
      {durationParts(hours).map(([n, u]) => (
        <span key={u}>
          {n}
          <small>{u}</small>
        </span>
      ))}
    </span>
  )
}

/** The hero's move time on one line: a date more than a week out keeps its time, smaller, beside it. */
function MoveBig({ at, now }: { at: Date; now: number }) {
  const [big, small] = fmtMoveTimeParts(at, new Date(now))
  return (
    <span className="move-big">
      {big}
      {small && <small>{small}</small>}
    </span>
  )
}

/** Why Dodger thinks the car moved, in a line under the question. */
function movedWhy(reason: MovedReason, street: string | null, deadline: Date | null, now: Date): string {
  if (reason === 'drive')
    return street
      ? `You started a drive from ${street} and didn’t save a new spot.`
      : 'You started a drive and didn’t save a new spot.'
  if (reason === 'driving')
    return street
      ? `You’re moving at driving speed, away from ${street}.`
      : 'You’re moving at driving speed, away from the car.'
  const by = deadline ? ` by ${fmtMoveTime(deadline, now)}` : ''
  return street
    ? `The car had to move off ${street}${by}. Dodger was closed then.`
    : `The car had to move${by}. Dodger was closed then.`
}
