import type { ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { notificationsSupported } from './notify.ts'

/** Whether reminders are on for this spot, and whether anything will actually deliver them. */
export function useAlertState(car: ParkedCar) {
  const kinds = usePrefs((p) => p.alerts)
  const on = !car.alertsOff && Object.values(kinds).some(Boolean)
  const notifications = notificationsSupported() && Notification.permission === 'granted'
  const calendar = !!car.deadline && car.calendarFor === car.deadline.toISOString()
  return { on, notifications, calendar, delivered: notifications || calendar }
}
