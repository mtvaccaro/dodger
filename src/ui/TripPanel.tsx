import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { carCoversTrip, tripValid, type Trip } from '../engine/trip.ts'
import { nyDay } from '../engine/time.ts'
import type { Dataset } from '../engine/types.ts'
import type { WalkInfo } from '../engine/zones.ts'
import type { ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { Button } from './Button.tsx'
import { Callout } from './Callout.tsx'
import type { FindRequest } from './FindSpot.tsx'
import { fmtMoveTime } from './format.ts'
import { fmtTripDay } from './format.ts'
import { currentTrip, tripOutlookFor } from './moveWindow.ts'
import { refreshReminders } from './parkActions.ts'
import { ScreenHeader } from './ScreenHeader.tsx'

type Props = {
  car: ParkedCar | null
  ds: Dataset | null
  /** Walk times from home; null without home or before they're worked out. */
  walk: Map<string, WalkInfo> | null
  onBack: () => void
  /** Plan a drive to a block that lasts the trip. */
  onFind: (req: FindRequest) => void
  /** Opened from the parked card or You, for tracking. */
  from: 'car' | 'you'
}

/**
 * Trip mode (DODGER-260): the days you're away, whether the car's spot lasts them, and if not, whether any block in
 * the walk does, with a drive to them. When none does, it says so as soon as the dates are in.
 */
export function TripPanel({ car, ds, walk, onBack, onFind, from }: Props) {
  const prefs = usePrefs()
  const saved = currentTrip(prefs)
  // The day the screen opened: what "today" and a sensible default trip are.
  const [opened] = useState(() => new Date())
  const today = nyDay(opened).key
  const [leave, setLeave] = useState(saved?.from ?? nyDay(opened, 1).key)
  const [back, setBack] = useState(saved?.until ?? nyDay(opened, 4).key)
  useEffect(() => track('trip_opened', { from, saved: !!saved }), [from, saved])

  const trip: Trip = { from: leave, until: back }
  const valid = tripValid(trip, opened)
  const outlook = useMemo(
    () => (valid && ds && walk ? tripOutlookFor(ds, walk, trip, prefs) : null),
    // The dates are the trip; the rest only matters when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [valid, ds, walk, leave, back, prefs.calendarEdits, prefs.zones, prefs.expandRed],
  )
  const covered = !!car && !!outlook && !car.noRules && carCoversTrip(car.deadline, outlook.back)
  const backDay = fmtTripDay(back)

  const save = (andFind: boolean) => {
    prefs.set({ trip })
    refreshReminders()
    track('trip_set', {
      from,
      days: outlook ? Math.round((outlook.back.getTime() - outlook.leave.getTime()) / 86_400_000) : null,
      car_covers: covered,
      blocks: outlook?.faces.length ?? null,
      find: andFind,
    })
    if (!andFind || !outlook) return onBack()
    // Moving the car now, or a route for later when you'd park closer to the trip.
    const later = outlook.parkAt.getTime() - Date.now() > 30 * 60_000
    onFind({ mode: 'trip', target: outlook.back, startAt: later ? outlook.parkAt : null, near: null })
  }
  const clear = () => {
    prefs.set({ trip: null })
    refreshReminders()
    track('trip_cleared', { from })
    onBack()
  }

  let result = null
  if (leave > back) result = <p className="hint">Pick a day back that’s after the day you leave.</p>
  else if (!valid) result = <p className="hint">Pick days that haven’t passed.</p>
  else if (!prefs.home) result = <p className="hint">Set home in You to check the blocks near it.</p>
  else if (!outlook) result = <p className="hint">Checking blocks near home…</p>
  else if (covered)
    result = (
      <Callout tone="good" icon={CircleCheck} title="Your spot is good through the trip">
        {car!.deadline ? `It’s good until ${fmtMoveTime(car!.deadline)}.` : 'No sweeping there in the next 45 days.'}
      </Callout>
    )
  else if (outlook.faces.length)
    result = (
      <Callout
        tone="info"
        icon={Info}
        title={`${outlook.faces.length === 1 ? '1 block' : `${outlook.faces.length} blocks`} near home ${outlook.faces.length === 1 ? 'is' : 'are'} good through ${backDay}`}
      >
        {car?.noRules
          ? 'Your spot has no rules on file. Move the car to one of these before you go.'
          : car?.deadline
            ? `Your spot runs out ${fmtMoveTime(car.deadline)}. Move the car to one of these before you go.`
            : 'Find a spot on one before you go.'}
      </Callout>
    )
  else
    result = (
      <Callout tone="alert" icon={CircleAlert} title={`No block near home is good through ${backDay}`}>
        {outlook.longest === undefined
          ? 'Dodger has no blocks with rules on file in your walk.'
          : `The longest stay in your walk ends ${fmtMoveTime(outlook.longest)}. Plan for someone to move the car, or try a longer walk in You.`}
      </Callout>
    )

  const canFind = valid && !!outlook && !covered && outlook.faces.length > 0
  return (
    <>
      {from === 'you' ? (
        <ScreenHeader title="Going away" onBack={onBack} />
      ) : (
        <ScreenHeader title="Going away" onClose={onBack} />
      )}
      <p className="hint">
        Dodger checks the car can stay from the evening before you leave until the day you’re back.
      </p>
      <div className="trip-dates">
        <label className="field">
          Leaving
          <input type="date" value={leave} min={today} onChange={(e) => e.target.value && setLeave(e.target.value)} />
        </label>
        <label className="field">
          Back
          <input type="date" value={back} min={leave} onChange={(e) => e.target.value && setBack(e.target.value)} />
        </label>
      </div>
      {result}
      <div className="stack">
        {canFind ? (
          <>
            <Button variant="primary" size="lg" onClick={() => save(true)}>
              Find a spot for the trip
            </Button>
            <Button variant="secondary" onClick={() => save(false)}>
              Save trip
            </Button>
          </>
        ) : (
          <Button variant="primary" size="lg" disabled={!valid} onClick={() => save(false)}>
            Save trip
          </Button>
        )}
        {saved && (
          <Button variant="quiet" tone="danger" onClick={clear}>
            Remove trip
          </Button>
        )}
      </div>
    </>
  )
}
