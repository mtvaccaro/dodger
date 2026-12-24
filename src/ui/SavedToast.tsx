import { useParking, type ParkedCar } from '../store/parking.ts'
import { NO_SWEEP_LINE, fmtWhen } from './format.ts'
import { useReminderChoice, useSyncing } from './push.ts'
import { useAlertState } from './useAlertState.ts'

/**
 * "Spot saved · Move by Wed 11:30 AM · Reminders on", the toast after Save spot. The reminder part follows the parked
 * car's live state (useAlertState), so it says "Reminders on" only once the server has confirmed this spot.
 */
export function SavedToastText() {
  const car = useParking((s) => s.car)
  if (!car) return <>Spot saved</>
  return <Text car={car} />
}

function Text({ car }: { car: ParkedCar }) {
  const state = useAlertState(car)
  const syncing = useSyncing()
  const choice = useReminderChoice()
  // Real spaces around the dot, so a narrow screen breaks the line between parts, never inside one.
  const sep = (
    <>
      {' '}
      <span className="sep">·</span>{' '}
    </>
  )
  if (state.summary === 'nothing' && car.noRules) return <>Spot saved{sep}No rules on file. Check the sign</>
  if (state.summary === 'nothing' && car.noSweep) return <>Spot saved{sep}{NO_SWEEP_LINE}</>
  if (state.summary === 'nothing') return <>Spot saved{sep}No move time in the next 45 days</>
  const reminders =
    state.on && !state.pending ? (
      // The move time is now: no reminders to set, and nothing to add to a calendar.
      <span className="warn">No reminders left</span>
    ) : state.summary === 'push' ? (
      <span className="good">Reminders on</span>
    ) : state.status === 'on' && state.on && syncing ? (
      'Setting reminders…'
    ) : state.status === 'on' && state.on ? (
      <span className="warn">Reminders not set</span>
    ) : state.summary === 'calendar' ? (
      'Calendar reminders'
    ) : state.summary === 'none' && choice === 'calendar' ? (
      <span className="warn">Add to calendar</span>
    ) : (
      <span className="warn">Reminders off</span>
    )
  return (
    <>
      <span className="nowrap">Spot saved</span>
      {sep}
      <span className="nowrap">Move by {fmtWhen(car.deadline!)}</span>
      {sep}
      <span className="nowrap">{reminders}</span>
    </>
  )
}
