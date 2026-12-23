import { BellOff, BellRing, CalendarCheck, CalendarPlus, Check, Loader2, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { useParking } from '../store/parking.ts'
import { usePrefs, type AlertKinds } from '../store/prefs.ts'
import { Callout } from './Callout.tsx'
import { fmtWhen } from './format.ts'
import { IosInstallSteps } from './InstallGate.tsx'
import {
  exportIcs,
  googleCalendarLink,
  markGoogleCalendar,
  refreshReminders,
  remindersFor,
  syncReminders,
} from './parkActions.ts'
import { inAppBrowser, iosTooOld, isAndroid, isIOS, isStandalone } from './platform.ts'
import { disablePush, usePushStatus, useReminderChoice, useSyncing, type PushStatus } from './push.ts'
import { turnOnReminders, unsupportedTitle } from './reminderFlow.ts'
import { useAlertState } from './useAlertState.ts'

const KINDS: { key: keyof AlertKinds; label: string; detail: string }[] = [
  { key: 'nightBefore', label: 'The night before', detail: 'At 8 PM' },
  { key: 'soon', label: '45 minutes before', detail: 'With your next drive ready' },
  { key: 'now', label: '10 minutes before', detail: 'Time to walk to the car' },
]

/**
 * Reminders: whether they reach this device and how, which ones go out (for every spot), this spot on or off, the
 * calendar backup, and how to turn notifications back on in the phone's settings. Opens from the parked card's
 * badge, the saved toast, and the You tab.
 */
export function AlertsPanel({
  car,
  onBack,
  backLabel = 'Done',
}: {
  car: ParkedCar | null
  onBack: () => void
  backLabel?: string
}) {
  const prefs = usePrefs()
  const updateCar = useParking((s) => s.updateCar)
  const status = usePushStatus()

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
        <h2>Reminders</h2>
        <button className="ghost small" onClick={onBack}>
          {backLabel}
        </button>
      </div>

      <DeliveryStatus car={car} />

      {car?.deadline && (
        <div className="toggle-group">
          <label className="toggle">
            <input type="checkbox" checked={!car.alertsOff} onChange={(e) => setSpot(e.target.checked)} />
            <span className="toggle-text">
              <b>Remind me about this spot</b>
              <small>{car.street ?? car.place.split(', ')[0]}</small>
            </span>
          </label>
        </div>
      )}

      <p className="section-title">Which reminders</p>
      <div className="toggle-group">
        {KINDS.map((k) => (
          <label key={k.key} className="toggle">
            <input
              type="checkbox"
              checked={prefs.alerts[k.key]}
              disabled={!!car?.alertsOff}
              onChange={(e) => setKind(k.key, e.target.checked)}
            />
            <span className="toggle-text">
              <b>{k.label}</b>
              <small>{k.detail}</small>
            </span>
          </label>
        ))}
      </div>

      {car && <CalendarSection car={car} status={status} />}

      {status === 'on' && (
        <>
          <details className="install-more">
            <summary>Not getting reminders?</summary>
            <NotificationSteps lead="Check that notifications are on for Dodger:" />
          </details>
          <button className="ghost small danger" onClick={() => void disablePush()}>
            Turn off reminders
          </button>
        </>
      )}
    </>
  )
}

/** Whether reminders will reach this device, said plainly, with the one thing to do about it. */
function DeliveryStatus({ car }: { car: ParkedCar | null }) {
  const status = usePushStatus()
  const choice = useReminderChoice()
  const syncing = useSyncing()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const turnOn = async () => {
    setBusy(true)
    setFailed((await turnOnReminders('alerts')) === 'unavailable')
    setBusy(false)
  }

  if (status === 'on') return car ? <SpotPushStatus car={car} syncing={syncing} /> : <OnForEverySpot />
  if (status === 'denied')
    return (
      <Callout tone="warn" icon={BellOff} title="Notifications are off for Dodger">
        <NotificationSteps lead="To turn them back on:" />
      </Callout>
    )
  if (status === 'unsupported')
    return (
      <>
        <Callout tone="warn" icon={BellOff} title={unsupportedTitle()}>
          Add your reminders to your calendar instead.
        </Callout>
        {isIOS && !isStandalone() && !inAppBrowser && !iosTooOld && (
          <details className="install-more">
            <summary>Get reminders from Dodger instead</summary>
            <IosInstallSteps />
          </details>
        )}
      </>
    )
  return (
    <>
      {failed ? (
        <Callout tone="warn" icon={BellOff} title="Couldn’t turn on reminders">
          Couldn’t reach our server. Try again or use your calendar.
        </Callout>
      ) : (
        <Callout tone="warn" icon={BellOff} title="Reminders are off">
          {choice === 'calendar'
            ? 'You’re using your calendar. Turn these on to hear from Dodger too.'
            : 'Get a heads-up before the sweep, even with Dodger closed.'}
        </Callout>
      )}
      <button className="primary" disabled={busy} onClick={turnOn}>
        {busy ? (
          <>
            <Loader2 size={18} className="spin" aria-hidden />
            Turning on…
          </>
        ) : (
          'Turn on reminders'
        )}
      </button>
    </>
  )
}

function OnForEverySpot() {
  return (
    <Callout tone="good" icon={BellRing} title="Reminders on">
      Dodger reminds you about every spot you save.
    </Callout>
  )
}

/** Push is on: has the server confirmed this spot's reminders? */
function SpotPushStatus({ car, syncing }: { car: ParkedCar; syncing: boolean }) {
  const state = useAlertState(car)
  const upcoming = remindersFor(car)
  if (state.summary === 'nothing' || state.summary === 'off') return <OnForEverySpot />
  if (state.push)
    return (
      <Callout tone="good" icon={BellRing} title="Reminders on">
        {upcoming.length
          ? `Next: ${upcoming.map((r) => fmtWhen(r.at)).join(', ')}.`
          : 'All of them have gone out for this spot.'}
      </Callout>
    )
  if (syncing) return <p className="hint">Setting your reminders…</p>
  // Subscribed, but the server hasn't confirmed this spot (offline, or it failed): say so and retry.
  return (
    <Callout tone="warn" icon={RefreshCw} title="Couldn't set your reminders">
      Check your connection.{' '}
      <button className="ghost small" onClick={() => void syncReminders()}>
        Try again
      </button>
    </Callout>
  )
}

/** The calendar: a backup with push on, the way reminders arrive without it. */
function CalendarSection({ car, status }: { car: ParkedCar; status: PushStatus }) {
  const state = useAlertState(car)
  if (!car.deadline || !state.on) return null
  if (!state.pending)
    return <p className="hint">No reminders left before this move. Nothing to add to your calendar.</p>
  return (
    <>
      <p className="section-title">{status === 'on' ? 'Calendar backup' : 'Add to your calendar'}</p>
      <CalendarButtons car={car} />
      {state.staleCalendar && (
        <Callout tone="warn" icon={CalendarCheck} title="Your move time changed">
          Add it to your calendar again to update it.
        </Callout>
      )}
    </>
  )
}

export function CalendarButtons({
  car,
  primary,
  onAdded,
}: {
  car: ParkedCar
  primary?: boolean
  onAdded?: () => void
}) {
  const state = useAlertState(car)
  const [picking, setPicking] = useState(false)
  const google = !isIOS ? googleCalendarLink(car) : null
  if (!state.pending) return null
  const addIcs = () => {
    exportIcs(car)
    setPicking(false)
    onAdded?.()
  }
  return (
    <div className="calendar-buttons">
      <button
        className={primary ? 'primary' : undefined}
        aria-expanded={google ? picking : undefined}
        onClick={() => (google ? setPicking((p) => !p) : addIcs())}
      >
        {state.calendar ? (
          <>
            <Check size={18} /> In your calendar
          </>
        ) : (
          <>
            <CalendarPlus size={18} /> Add to calendar
          </>
        )}
      </button>
      {google && picking && (
        <div className="segmented calendar-pick" role="group" aria-label="Which calendar">
          <a
            href={google}
            target="_blank"
            rel="noreferrer"
            onClick={() => {
              markGoogleCalendar(car)
              setPicking(false)
              onAdded?.()
            }}
          >
            Google Calendar
          </a>
          <button onClick={addIcs}>Other calendar app</button>
        </div>
      )}
    </div>
  )
}

/** Where notifications for Dodger are switched on and off, for the platform you're on. */
export function NotificationSteps({ lead }: { lead: string }) {
  if (isIOS)
    return (
      <p className="hint">
        {lead} open <b>Settings</b> → <b>Notifications</b> → <b>Dodger</b> → <b>Allow Notifications</b>.
      </p>
    )
  if (isAndroid)
    return (
      <p className="hint">
        {lead}{' '}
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
  return (
    <p className="hint">
      {lead} allow notifications for this site in your browser’s site settings (the icon left of the address bar).
    </p>
  )
}
