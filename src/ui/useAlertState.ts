import type { ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { reminderKey, remindersFor } from './parkActions.ts'
import { usePushStatus } from './push.ts'

export type AlertSummary =
  /** Push is on and the server confirmed it has this spot's reminders. */
  | 'push'
  /** Only a calendar export for this spot's current move time. */
  | 'calendar'
  /** Reminders wanted, but nothing will deliver them. */
  | 'none'
  /** Turned off for this spot (or every kind is off). */
  | 'off'
  /** Nothing to remind about: no move time within 45 days. */
  | 'nothing'

/** Whether reminders will actually reach you for this spot, and how. The app never claims more than this. */
export function useAlertState(car: ParkedCar) {
  const kinds = usePrefs((p) => p.alerts)
  const status = usePushStatus()
  const on = !car.alertsOff && Object.values(kinds).some(Boolean)
  /**
   * Reminders still to come for this spot. None once the last one's time has passed (parked in a sweep that's on now,
   * say): then there's nothing to send or add to a calendar.
   */
  const pending = on && remindersFor(car).length > 0
  const push = status === 'on' && !!car.pushFor && car.pushFor === reminderKey(car)
  const calendar = !!car.deadline && car.calendarFor === car.deadline.toISOString()
  /** A calendar export for an older move time. */
  const staleCalendar = !!car.calendarFor && !calendar
  const summary: AlertSummary = !car.deadline
    ? 'nothing'
    : !on
      ? 'off'
      : push
        ? 'push'
        : calendar
          ? 'calendar'
          : 'none'
  return { on, pending, push, status, calendar, staleCalendar, summary, delivered: push || calendar }
}

export const ALERT_LABEL: Record<AlertSummary, string> = {
  push: 'Reminders on',
  calendar: 'Calendar reminders',
  none: 'No reminders. Set up',
  off: 'Reminders off',
  nothing: 'No move time',
}
