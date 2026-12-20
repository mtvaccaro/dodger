import type { ParkedCar } from '../store/parking.ts'
import { useParking } from '../store/parking.ts'
import { usePrefs, type AlertKinds } from '../store/prefs.ts'
import { fmtWhen } from './format.ts'
import { refreshReminders, remindersFor } from './parkActions.ts'
import { ReminderChannels } from './ReminderChannels.tsx'
import { useAlertState } from './useAlertState.ts'

const KINDS: { key: keyof AlertKinds; label: string; detail?: string }[] = [
  { key: 'nightBefore', label: 'The night before', detail: 'At 8 PM' },
  { key: 'soon', label: '45 min before', detail: 'With your drive ready' },
  { key: 'now', label: '10 min before' },
]

/** Move reminders: on or off for this spot, which ones (for every spot), and how they reach you. */
export function AlertsPanel({ car, onBack }: { car: ParkedCar; onBack: () => void }) {
  const prefs = usePrefs()
  const updateCar = useParking((s) => s.updateCar)
  const state = useAlertState(car)
  const upcoming = remindersFor(car)

  const setKind = (key: keyof AlertKinds, v: boolean) => {
    prefs.set({ alerts: { ...prefs.alerts, [key]: v } })
    refreshReminders()
  }
  const setSpot = (on: boolean) => {
    updateCar({ alertsOff: !on })
    refreshReminders()
  }

  return (
    <>
      <div className="step-title">
        <h2>Alerts</h2>
        <button className="ghost small" onClick={onBack}>
          Done
        </button>
      </div>
      <div className="toggle-group">
        <label className="toggle">
          <input type="checkbox" checked={!car.alertsOff} onChange={(e) => setSpot(e.target.checked)} />
          <span className="toggle-text">
            <b>Remind me to move</b>
            <small>From this spot</small>
          </span>
        </label>
      </div>

      <p className="label">Reminders (for every spot)</p>
      <div className="toggle-group">
        {KINDS.map((k) => (
          <label key={k.key} className="toggle">
            <input
              type="checkbox"
              checked={prefs.alerts[k.key]}
              disabled={!!car.alertsOff}
              onChange={(e) => setKind(k.key, e.target.checked)}
            />
            <span className="toggle-text">
              <b>{k.label}</b>
              {k.detail && <small>{k.detail}</small>}
            </span>
          </label>
        ))}
      </div>
      {state.on && upcoming.length > 0 && <p className="hint">Next: {upcoming.map((r) => fmtWhen(r.at)).join(', ')}</p>}

      {state.on && (
        <>
          <p className="label">How they reach you</p>
          <ReminderChannels car={car} mode="manage" />
        </>
      )}
    </>
  )
}
