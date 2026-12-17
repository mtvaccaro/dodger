import { useEffect, useState } from 'react'
import type { BlockFace } from '../engine/types.ts'
import type { ParkedCar } from '../store/parking.ts'
import { useParking } from '../store/parking.ts'
import { band, fmtScore } from '../engine/grade.ts'
import { SCORE_COLOR } from './colors.ts'
import { fmtRunway, fmtWhen } from './format.ts'
import { enableNotifications, notificationsSupported, scheduleInApp } from './notify.ts'
import { exportIcs, markSuspended, remindersFor } from './parkActions.ts'

const ASP_X = 'https://x.com/NYCASP'
const ASP_DOT = 'https://www.nyc.gov/dot/asprules'

type Props = { car: ParkedCar; face: BlockFace | undefined; onOpenRoute: (which: 'A' | 'B') => void }

export function ParkedCard({ car, face, onOpenRoute }: Props) {
  const leave = useParking((s) => s.leave)
  const [asking, setAsking] = useState(false)
  const [notif, setNotif] = useState(notificationsSupported() && Notification.permission === 'granted')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => scheduleInApp(remindersFor(car)), [car])

  const hoursLeft = car.deadline ? (car.deadline.getTime() - now) / 3600_000 : Infinity
  const late = hoursLeft <= 0
  // Snow suspensions are announced the evening before or early that morning.
  const showSnowCheck = car.deadline && hoursLeft < 14 && car.deadlineKind === 'cleaning'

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

  return (
    <>
      <div className="step-title">
        <h2>🚗 {face?.name ?? 'Parked'}</h2>
        {car.score != null && (
          <span className="grade big" style={{ background: SCORE_COLOR[band(car.score)] }} title="Spot score">
            {fmtScore(car.score)}
          </span>
        )}
      </div>
      <p className="hint">{car.place}</p>
      <p className={late ? 'warn big-line' : 'big-line'}>
        {car.deadline
          ? late
            ? `Ticketable since ${fmtWhen(car.deadline)}`
            : `Move by ${fmtWhen(car.deadline)}`
          : face?.disqualified === 'noData'
            ? 'No sign data for this curb — check the signs'
            : 'No restriction in the next 45 days'}
        {!late && car.deadline && <small> · {fmtRunway(hoursLeft)} left</small>}
      </p>
      {showSnowCheck && (
        <div className="banner">
          Snow or emergency? Check before you move:{' '}
          <a href={ASP_X} target="_blank" rel="noreferrer">
            @NYCASP
          </a>{' '}
          ·{' '}
          <a href={ASP_DOT} target="_blank" rel="noreferrer">
            NYC DOT
          </a>
          {face && (
            <button className="ghost small" onClick={() => markSuspended(car, face)}>
              It's suspended — update my deadline
            </button>
          )}
        </div>
      )}
      {car.deadline && (
        <>
          <p className="label">Find your next spot</p>
          <p className="hint">
            Search drives that start from your car,
            {car.deadline.getTime() - 45 * 60_000 > now
              ? ` planned for ${fmtWhen(new Date(car.deadline.getTime() - 45 * 60_000))}, 45 min before you have to move.`
              : ' planned for right now.'}
          </p>
          <div className="row">
            <button onClick={() => onOpenRoute('A')}>Longest stay</button>
            <button onClick={() => onOpenRoute('B')}>1 day+</button>
          </div>
        </>
      )}
      {car.deadline && (
        <div className="row">
          <button onClick={() => exportIcs(car)}>Add reminders to calendar</button>
          {notificationsSupported() && !notif && (
            <button onClick={async () => setNotif(await enableNotifications())}>Notify me</button>
          )}
        </div>
      )}
      <button className="primary big" onClick={() => setAsking(true)}>
        I moved the car
      </button>
    </>
  )
}
