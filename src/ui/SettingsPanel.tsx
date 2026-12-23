import { ChevronRight, UserRound } from 'lucide-react'
import { DATA_NOTE } from './format.ts'
import { useSession } from '../store/session.ts'
import { Callout } from './Callout.tsx'
import { useRef, useState } from 'react'
import { FeedbackSheet } from './FeedbackSheet.tsx'
import { lockNotes, unlockNotes, useNotesOn } from './noteTool.ts'
import { toast } from './toast.ts'
import { usePushStatus, useReminderChoice } from './push.ts'

/** The You tab's page: reminders, the home pin and walk that onboarding set, the privacy note, and the help page (/help/). */
export function SettingsPanel({
  onReminders,
  onHome,
  onPrivacy,
  onAccount,
  onSignIn,
  accounts,
}: {
  onReminders: () => void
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
          <button className="ghost small" onClick={onSignIn}>
            Sign in again
          </button>
        </Callout>
      )}
      <div className="toggle-group">
        {session.status !== 'signed-out' ? (
          <button className="toggle row-link" onClick={onAccount}>
            <span className="toggle-text">
              <b>Account</b>
              <small>{session.session?.user.email}</small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </button>
        ) : (
          session.status === 'signed-out' &&
          accounts && (
            <button className="toggle row-link" onClick={onSignIn}>
              <span className="toggle-text">
                <b>Sign in</b>
                <small>Keep your spot and moves on every phone</small>
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>
          )
        )}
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
            <small>Where Dodger looks for parking</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
        <button className="toggle row-link" onClick={onPrivacy}>
          <span className="toggle-text">
            <b>Privacy</b>
            <small>What Dodger stores and when it’s deleted</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
        {/* The help page lives on the site, outside the app; a new tab keeps the app where it was. */}
        <a className="toggle row-link" href="/help/" target="_blank" rel="noopener" style={{ textDecoration: 'none' }}>
          <span className="toggle-text">
            <b>Help</b>
            <small>Install, reminders and how to reach us</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </a>
        <button className="toggle row-link" onClick={() => setFeedback(true)}>
          <span className="toggle-text">
            <b>Send feedback</b>
            <small>Tell us what’s broken or missing</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
        {notes && (
          <button className="toggle row-link" onClick={lockNotes}>
            <span className="toggle-text">
              <b>Note tool</b>
              <small>On for this phone. Tap to turn off</small>
            </span>
          </button>
        )}
      </div>
      {/* What the rules rest on, said once where settings live; the block sheet on the map says it too. */}
      <p className="hint small">
        {DATA_NOTE} If a block looks off, tap This looks wrong under your spot or on the block.
      </p>
      {feedback && <FeedbackSheet screen="You" onClose={() => setFeedback(false)} />}
    </>
  )
}
