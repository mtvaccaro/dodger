import { CircleCheck } from 'lucide-react'
import type { ParkedCar } from '../store/parking.ts'
import { fmtWhen } from './format.ts'
import { ReminderChannels } from './ReminderChannels.tsx'

/**
 * Right after "Save spot": the move-by time, then reminders, before anything else (the Victory Lap waits on the
 * parked card). If push is already on this just confirms the times.
 */
export function SavedStep({ car, onDone }: { car: ParkedCar; onDone: () => void }) {
  return (
    <>
      <div className="saved-head">
        <CircleCheck size={28} className="saved-check" />
        <div>
          <h2>Spot saved</h2>
          <p className="hint">{car.deadline ? `Move by ${fmtWhen(car.deadline)}` : 'No move time in the next 45 days'}</p>
        </div>
      </div>
      <ReminderChannels car={car} mode="ask" />
      <button onClick={onDone}>Continue</button>
    </>
  )
}
