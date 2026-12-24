import { Flag, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { track } from './analytics.ts'
import { AskDialog } from './Ask.tsx'
import { Button } from './Button.tsx'
import { Callout } from './Callout.tsx'
import { REPORT_REASONS, sendReport, type ReportReason } from './report.ts'
import { toast } from './toast.ts'

/** "This looks wrong": pick what's wrong, add a note if you like, send. Goes to Dodger, not your mail app. */
export function ReportSheet({ place, faceId, onClose }: { place: string; faceId: string; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const send = async () => {
    if (!reason) return
    setBusy(true)
    setFailed(false)
    const ok = await sendReport({ place, faceId, reason, note })
    setBusy(false)
    if (!ok) return setFailed(true)
    track('report_sent', { reason })
    toast({ content: 'Thanks. We’ll check this block.' })
    onClose()
  }

  return (
    <AskDialog
      icon={Flag}
      tone="off"
      title="What’s wrong?"
      titleId="report-title"
      className="report-card"
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" size="lg" disabled={!reason || busy} onClick={send}>
            {busy ? 'Sending…' : 'Send'}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <p className="hint">{place}</p>
      <div className="report-reasons" role="radiogroup" aria-label="What’s wrong">
        {REPORT_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={reason === r}
            className={`choice${reason === r ? ' on' : ''}`}
            onClick={() => setReason(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <textarea
        className="report-note"
        rows={3}
        maxLength={500}
        placeholder="What does the sign say? (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {failed && <Callout tone="alert" icon={WifiOff} title="Couldn’t send. Check your connection and try again." />}
    </AskDialog>
  )
}
