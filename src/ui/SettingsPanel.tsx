import { ChevronRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { FeedbackSheet } from './FeedbackSheet.tsx'
import { lockNotes, unlockNotes, useNotesOn } from './noteTool.ts'
import { toast } from './toast.ts'
import { usePushStatus, useReminderChoice } from './push.ts'

/** The gear: reminders, the home pin and walk that onboarding set, the privacy note, and the help page (/help/). */
export function SettingsPanel({
  onReminders,
  onHome,
  onPrivacy,
  onBack,
}: {
  onReminders: () => void
  onHome: () => void
  onPrivacy: () => void
  onBack: () => void
}) {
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
      <div className="step-title">
        <h2 onPointerDown={startHold} onPointerUp={endHold} onPointerLeave={endHold} style={{ userSelect: 'none', WebkitUserSelect: 'none' }}>
          Settings
        </h2>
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
      {feedback && <FeedbackSheet screen="Settings" onClose={() => setFeedback(false)} />}
    </>
  )
}
