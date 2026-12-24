import { useParking, type ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { fmtWhen } from './format.ts'
import { inAppBrowser, iosTooOld, isIOS } from './platform.ts'
import { remindersFor, syncReminders } from './parkActions.ts'
import {
  enablePush,
  pushStatus,
  reminderChoice,
  sendTestPush,
  setReminderChoice,
  subscribe,
  type EnableResult,
} from './push.ts'

/**
 * What comes after Save spot, reminder-wise:
 * - 'silent': push is on for this device; the spot's reminders are scheduled without a word.
 * - 'ask': nothing decided yet; the full-screen ask comes first (ReminderAsk). With notifications blocked for the
 *   site, that ask offers the calendar.
 * - 'none': nothing to ask. Either there's nothing to remind about, or this device already said no (or chose the
 *   calendar, or turned reminders off), and Dodger doesn't ask again on every park.
 */
export function reminderStepFor(car: ParkedCar): 'silent' | 'ask' | 'none' {
  const kinds = usePrefs.getState().alerts
  if (!car.deadline || car.alertsOff || !Object.values(kinds).some(Boolean)) return 'none'
  // Every reminder's time has already passed (the move time is now): nothing to ask about.
  if (!remindersFor(car).length) return 'none'
  const status = pushStatus()
  if (status === 'on') return 'silent'
  const choice = reminderChoice()
  // Allowed before but the subscription went missing (cleared storage, a rotated endpoint): subscribe again quietly.
  if (status === 'off' && permissionGranted() && choice !== 'off') return 'silent'
  // Blocked for this site: still ask once, as the calendar version (ReminderAsk), so the first spot gets a reminder.
  return choice ? 'none' : 'ask'
}

const permissionGranted = () => typeof Notification !== 'undefined' && Notification.permission === 'granted'

/** After a save that needs no ask: make sure a lost subscription is back before the spot goes to the server. */
export async function resumePush() {
  if (pushStatus() === 'off' && permissionGranted() && (await subscribe())) await syncReminders()
}

/**
 * Turn on push from a tap (iPhone refuses the system prompt otherwise), record the answer, and schedule the current
 * spot. A test push proves it works end to end.
 */
export async function turnOnReminders(surface: string): Promise<EnableResult> {
  const r = await enablePush()
  if (r === 'on') {
    setReminderChoice('push')
    track('push_permission_granted', { surface })
    await syncReminders()
    const car = useParking.getState().car
    const first = car ? remindersFor(car)[0] : undefined
    void sendTestPush(first ? `Reminders are on. The first one comes ${fmtWhen(first.at)}.` : 'Reminders are on.')
  } else if (r === 'denied') {
    setReminderChoice('declined')
    track('push_permission_denied', { surface })
  }
  return r
}

/** Why this browser can't get push, as a heading. */
export function unsupportedTitle() {
  if (inAppBrowser) return `Open Dodger in ${isIOS ? 'Safari' : 'Chrome'} for reminders`
  if (iosTooOld) return 'Reminders need iOS 16.4 or later'
  if (isIOS) return 'iPhone only sends reminders to apps on the Home Screen'
  return 'This browser can’t send reminders'
}
