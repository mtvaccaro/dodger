import { Flag } from 'lucide-react'
import { useState } from 'react'
import { track } from './analytics.ts'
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
    <div className="ask-backdrop" role="dialog" aria-modal="true" aria-labelledby="report-title" onClick={onClose}>
      <div className="ask-card report-card" onClick={(e) => e.stopPropagation()}>
        <span className="ask-icon off" aria-hidden>
          <Flag size={20} strokeWidth={2.2} />
        </span>
        <h2 id="report-title">What’s wrong?</h2>
        <p className="hint">{place}</p>
        <div className="report-reasons" role="radiogroup" aria-label="What’s wrong">
          {REPORT_REASONS.map((r) => (
            <button
              key={r}
              role="radio"
              aria-checked={reason === r}
              className={`report-reason${reason === r ? ' on' : ''}`}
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
        {failed && <p className="report-error">Couldn’t send. Check your connection and try again.</p>}
        <button className="primary big" disabled={!reason || busy} onClick={send}>
          {busy ? 'Sending…' : 'Send'}
        </button>
        <button className="ghost small" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  )
}
