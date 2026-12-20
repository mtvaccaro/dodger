import { ChevronRight } from 'lucide-react'
import { usePushStatus, useReminderChoice } from './push.ts'

/** The gear: reminders, and the home pin and walk that onboarding set. */
export function SettingsPanel({
  onReminders,
  onHome,
  onBack,
}: {
  onReminders: () => void
  onHome: () => void
  onBack: () => void
}) {
  const status = usePushStatus()
  const choice = useReminderChoice()
  const reminders =
    status === 'on'
      ? 'On'
      : status === 'denied'
        ? 'Off in your phone’s settings'
        : status === 'unsupported' || choice === 'calendar'
          ? 'Calendar'
          : 'Off'
  return (
    <>
      <div className="step-title">
        <h2>Settings</h2>
        <button className="ghost small" onClick={onBack}>
          Done
        </button>
      </div>
      <div className="toggle-group">
        <button className="toggle row-link" onClick={onReminders}>
          <span className="toggle-text">
            <b>Reminders</b>
            <small>{reminders}</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
        <button className="toggle row-link" onClick={onHome}>
          <span className="toggle-text">
            <b>Home and walking distance</b>
            <small>Where Dodger looks for curbs</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
      </div>
    </>
  )
}
