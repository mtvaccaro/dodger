import { BellOff, BellRing, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { CalendarButtons, NotificationSteps } from './AlertsPanel.tsx'
import { track } from './analytics.ts'
import { AskScreen, SpotSaved } from './Ask.tsx'
import { Button } from './Button.tsx'
import { Callout } from './Callout.tsx'
import { fmtWhen } from './format.ts'
import { IosInstallSteps } from './InstallGate.tsx'
import { exportIcs } from './parkActions.ts'
import { inAppBrowser, iosTooOld, isIOS, isStandalone } from './platform.ts'
import { pushStatus, setReminderChoice } from './push.ts'
import { turnOnReminders, unsupportedTitle } from './reminderFlow.ts'

/**
 * The reminders ask, once per device, right after the first Save spot that has a move time. It says what the
 * reminders are before the system prompt appears, and only a tap on Turn on reminders opens that prompt. The calendar
 * is the quieter way out; Not now remembers the answer so the next park doesn't ask again (Reminders can still turn
 * them on). Where this browser can't get push, the calendar leads instead.
 */
export function ReminderAsk({ car, onDone }: { car: ParkedCar; onDone: () => void }) {
  const [supported] = useState(() => pushStatus() !== 'unsupported')
  // Notifications blocked for this site, before this ask or by Don't Allow on its system prompt: the calendar instead.
  const [blocked, setBlocked] = useState(() => pushStatus() === 'denied')
  const canPush = supported && !blocked
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [shownPush] = useState(canPush)
  useEffect(() => track('reminder_soft_ask_shown', { surface: 'after_save', push: shownPush }), [shownPush])

  const turnOn = async () => {
    setBusy(true)
    const r = await turnOnReminders('after_save')
    setBusy(false)
    if (r === 'unavailable') setFailed(true)
    else if (r === 'denied') setBlocked(true)
    else onDone()
  }
  const calendar = () => {
    setReminderChoice('calendar')
    exportIcs(car)
    onDone()
  }
  const notNow = () => {
    setReminderChoice('declined')
    track('reminder_soft_ask_dismissed', { surface: 'after_save' })
    onDone()
  }

  const pushAsk = canPush && !failed
  return (
    <AskScreen
      icon={canPush ? BellRing : BellOff}
      tone={canPush ? 'go' : 'off'}
      title={pushAsk ? 'Get reminded before the sweep' : 'Add your move time to your calendar'}
      titleId="reminder-ask-title"
      lead={<SpotSaved moveBy={fmtWhen(car.deadline!)} />}
      actions={
        <>
          {pushAsk ? (
            <>
              <Button variant="primary" size="lg" disabled={busy} onClick={turnOn}>
                {busy ? (
                  <>
                    <Loader2 size={18} className="spin" aria-hidden />
                    Turning on…
                  </>
                ) : (
                  'Turn on reminders'
                )}
              </Button>
              <Button variant="quiet" onClick={calendar}>
                Use my calendar instead
              </Button>
            </>
          ) : (
            <CalendarButtons
              car={car}
              primary
              onAdded={() => {
                setReminderChoice('calendar')
                onDone()
              }}
            />
          )}
          <Button variant="quiet" onClick={notNow}>
            Not now
          </Button>
        </>
      }
      foot="You can change this anytime in Reminders."
    >
      {pushAsk ? (
        <p>The night before, 45 minutes before and 10 minutes before. Even with Dodger closed.</p>
      ) : (
        <>
          {failed ? (
            <Callout tone="warn" icon={BellOff} title="Couldn’t turn on reminders">
              Couldn’t reach our server. Use your calendar instead.
            </Callout>
          ) : blocked ? (
            <p>Notifications are off for Dodger. Your calendar can remind you instead.</p>
          ) : (
            <p>{unsupportedTitle()}. Your calendar can remind you instead.</p>
          )}
          {blocked && !failed && <NotificationSteps lead="To get reminders from Dodger later," />}
          {!failed && !blocked && isIOS && !isStandalone() && !inAppBrowser && !iosTooOld && (
            <details className="install-more">
              <summary>Get reminders from Dodger instead</summary>
              <IosInstallSteps />
            </details>
          )}
        </>
      )}
    </AskScreen>
  )
}
