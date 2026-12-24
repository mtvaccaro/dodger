import { UserRound } from 'lucide-react'
import { DATA_NOTE } from './format.ts'
import { useSession } from '../store/session.ts'
import { Button } from './Button.tsx'
import { Callout } from './Callout.tsx'
import { List, ListRow } from './List.tsx'
import { useRef, useState } from 'react'
import { FeedbackSheet } from './FeedbackSheet.tsx'
import { lockNotes, unlockNotes, useNotesOn } from './noteTool.ts'
import { toast } from './toast.ts'
import { usePushStatus, useReminderChoice } from './push.ts'
import { usePrefs } from '../store/prefs.ts'
import { fmtTripDates } from './format.ts'
import { currentTrip } from './moveWindow.ts'

/** The You tab's page: reminders, the home pin and walk that onboarding set, the privacy note, and the help page (/help/). */
export function SettingsPanel({
  onReminders,
  onTrip,
  onHome,
  onPrivacy,
  onAccount,
  onSignIn,
  accounts,
}: {
  onReminders: () => void
  /** The trip screen (trip mode). */
  onTrip: () => void
  onHome: () => void
  onPrivacy: () => void
  onAccount: () => void
  onSignIn: () => void
  /** Sign-in is offered on this server. */
  accounts: boolean
}) {
  const session = useSession()
  const status = usePushStatus()
  const choice = useReminderChoice()
  const notes = useNotesOn()
  const trip = currentTrip({ trip: usePrefs((p) => p.trip) })
  const [feedback, setFeedback] = useState(false)
  // Holding the title for a second unlocks Matt's Note tool on this phone (noteTool.ts). Nobody else has the key.
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const startHold = () => {
    hold.current = setTimeout(async () => {
      const key = window.prompt('Notes key')?.trim()
      if (!key) return
      const err = await unlockNotes(key)
      toast({ content: err ?? 'Note tool on. Look for the tab on the left edge.' })
    }, 1000)
  }
  const endHold = () => hold.current && clearTimeout(hold.current)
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
      <h1
        className="page-title"
        onPointerDown={startHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        style={{ userSelect: 'none', WebkitUserSelect: 'none' }}
      >
        You
      </h1>
      {session.status === 'expired' && (
        <Callout tone="warn" icon={UserRound} title="Your sign-in ended">
          Sign in again to keep this phone in step with your account.{' '}
          <Button variant="link" onClick={onSignIn}>
            Sign in again
          </Button>
        </Callout>
      )}
      <List>
        {session.status !== 'signed-out' ? (
          <ListRow title="Account" sub={session.session?.user.email} onClick={onAccount} />
        ) : (
          accounts && <ListRow title="Sign in" sub="Keep your spot and moves on every phone" onClick={onSignIn} />
        )}
        <ListRow title="Reminders" sub={reminders} onClick={onReminders} />
        <ListRow
          title="Going away"
          sub={trip ? `Away ${fmtTripDates(trip)}` : 'Check the car can stay while you’re away'}
          onClick={onTrip}
        />
        <ListRow title="Home and walking distance" sub="Where Dodger looks for parking" onClick={onHome} />
        <ListRow title="Privacy" sub="What Dodger stores and when it’s deleted" onClick={onPrivacy} />
        {/* The help page lives on the site, outside the app; a new tab keeps the app where it was. */}
        <ListRow title="Help" sub="Install, reminders and how to reach us" href="/help/" />
        <ListRow title="Send feedback" sub="Tell us what’s broken or missing" onClick={() => setFeedback(true)} />
        {notes && (
          <ListRow title="Note tool" sub="On for this phone. Tap to turn off" icon={null} onClick={lockNotes} />
        )}
      </List>
      {/* What the rules rest on, said once where settings live; the block sheet on the map says it too. */}
      <p className="hint small">
        {DATA_NOTE} If a block looks off, tap This looks wrong under your spot or on the block.
      </p>
      {feedback && <FeedbackSheet screen="You" onClose={() => setFeedback(false)} />}
    </>
  )
}
