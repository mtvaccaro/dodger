import { BellOff, BellRing, CalendarCheck, CalendarPlus, Check, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { track } from './analytics.ts'
import { Callout } from './Callout.tsx'
import { fmtWhen } from './format.ts'
import { IosInstallSteps } from './InstallGate.tsx'
import { exportIcs, googleCalendarLink, markGoogleCalendar, remindersFor, syncReminders } from './parkActions.ts'
import { inAppBrowser, iosTooOld, isAndroid, isIOS, isStandalone } from './platform.ts'
import { enablePush, sendTestPush, usePushStatus, useSyncing } from './push.ts'
import { useAlertState } from './useAlertState.ts'

/** How to turn notifications back on after saying no, for the platform you're on. */
export function UnblockSteps() {
  if (isIOS)
    return (
      <p className="hint">
        To turn them back on: open <b>Settings</b> → <b>Notifications</b> → <b>Dodger</b> → <b>Allow Notifications</b>.
      </p>
    )
  if (isAndroid)
    return (
      <p className="hint">
        To turn them back on:{' '}
        {isStandalone() ? (
          <>
            press and hold the Dodger icon → <b>App info</b> → <b>Notifications</b> → on.
          </>
        ) : (
          <>
            tap the icon left of the address bar → <b>Permissions</b> → <b>Notifications</b> → <b>Allow</b>.
          </>
        )}
      </p>
    )
  return <p className="hint">To turn them back on, allow notifications for this site in your browser's site settings.</p>
}

type Props = {
  car: ParkedCar
  /** 'ask': right after saving a spot, the soft ask comes first. 'manage': the Alerts screen. */
  mode: 'ask' | 'manage'
}

/**
 * How move reminders reach you: push when this browser can do it, the calendar when it can't (or you'd rather).
 * Never offers the system permission prompt without saying first what it's for, and always says plainly when
 * nothing will remind you.
 */
export function ReminderChannels({ car, mode }: Props) {
  const state = useAlertState(car)
  const status = usePushStatus()
  const syncing = useSyncing()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  /** "Use my calendar instead": skip the push pitch. */
  const [calendarOnly, setCalendarOnly] = useState(false)
  const upcoming = remindersFor(car)
  const asked = useRef(false)
  const pitching = status === 'off' && !calendarOnly && !failed

  useEffect(() => {
    if (pitching && !asked.current) {
      asked.current = true
      track('reminder_soft_ask_shown', { surface: mode })
    }
  }, [pitching, mode])

  if (!car.deadline) return <p className="hint">No move time in the next 45 days, so there's nothing to remind you about.</p>

  const turnOn = async () => {
    setBusy(true)
    const r = await enablePush()
    if (r === 'on') {
      track('push_permission_granted', { surface: mode })
      await syncReminders()
      const first = remindersFor(car)[0]
      void sendTestPush(first ? `You're set. We'll ping you ${fmtWhen(first.at)}.` : "You're set.")
    } else if (r === 'denied') track('push_permission_denied', { surface: mode })
    else if (r === 'unavailable') setFailed(true)
    setBusy(false)
  }

  const google = !isIOS ? googleCalendarLink(car) : null
  const calendar = (
    <div className="calendar-buttons">
      <button onClick={() => exportIcs(car)} className={state.summary === 'calendar' ? '' : undefined}>
        {state.calendar ? (
          <>
            <Check size={18} /> In your calendar
          </>
        ) : (
          <>
            <CalendarPlus size={18} /> {isIOS ? 'Add to my calendar' : 'Add to my calendar (.ics)'}
          </>
        )}
      </button>
      {google && (
        <a className="button" href={google} target="_blank" rel="noreferrer" onClick={() => markGoogleCalendar(car)}>
          <CalendarPlus size={18} /> Add to Google Calendar
        </a>
      )}
    </div>
  )

  return (
    <div className="channels">
      {state.push ? (
        <Callout tone="good" icon={BellRing} title="Reminders set">
          {upcoming.length
            ? `We'll ping you ${upcoming.map((r) => fmtWhen(r.at)).join(', ')}.`
            : 'All of them have gone out for this spot.'}
        </Callout>
      ) : status === 'on' && state.on && syncing ? (
        <p className="hint">Scheduling your reminders…</p>
      ) : status === 'on' && !state.push && state.on ? (
        // Subscribed, but the server hasn't confirmed this spot (offline, or it failed): say so and retry.
        <Callout tone="warn" icon={RefreshCw} title="Couldn't schedule your reminders yet">
          Check your connection.{' '}
          <button className="ghost small" onClick={() => void syncReminders()}>
            Try again
          </button>
        </Callout>
      ) : pitching ? (
        <>
          <h3>Want a heads-up before the sweeper?</h3>
          <p className="hint">Night before, 45 minutes, and 10 minutes before. They reach you even with Dodger closed.</p>
          <button className="primary" disabled={busy} onClick={turnOn}>
            {busy ? 'Turning on…' : 'Turn on reminders'}
          </button>
          <button className="ghost small" onClick={() => setCalendarOnly(true)}>
            Use my calendar instead
          </button>
        </>
      ) : status === 'denied' ? (
        <>
          <Callout tone="warn" icon={BellOff} title="Notifications are off for Dodger">
            Add your reminders to your calendar instead.
          </Callout>
          {calendar}
          <UnblockSteps />
        </>
      ) : status === 'unsupported' ? (
        <>
          <Callout tone="warn" icon={BellOff} title={unsupportedTitle()}>
            Add your reminders to your calendar instead.
          </Callout>
          {calendar}
          {isIOS && !isStandalone() && !inAppBrowser && !iosTooOld && (
            <details className="install-more">
              <summary>Get reminders from Dodger instead</summary>
              <IosInstallSteps />
            </details>
          )}
        </>
      ) : (
        <>
          {failed && (
            <Callout tone="warn" icon={BellOff} title="Couldn't turn on reminders">
              Our reminder server didn't answer. Use your calendar for this spot.
            </Callout>
          )}
          {calendar}
          {status === 'off' && (
            <button className="ghost small" onClick={() => (setCalendarOnly(false), setFailed(false))}>
              Get reminders from Dodger instead
            </button>
          )}
        </>
      )}

      {state.push && mode === 'manage' && (
        <>
          <p className="label">Backup</p>
          {calendar}
        </>
      )}
      {state.staleCalendar && (
        <Callout tone="warn" icon={CalendarCheck} title="Your move time changed">
          Update your calendar: add the reminders again and the old ones are replaced.
        </Callout>
      )}
      {state.on && !state.delivered && !pitching && (
        <p className="hint">Nothing will remind you about this spot yet.</p>
      )}
    </div>
  )
}

function unsupportedTitle() {
  if (inAppBrowser) return `Open Dodger in ${isIOS ? 'Safari' : 'Chrome'} for reminders`
  if (iosTooOld) return 'Reminders need iOS 16.4 or later'
  if (isIOS) return 'iPhone only sends reminders to apps on the Home Screen'
  return "This browser can't send reminders"
}
