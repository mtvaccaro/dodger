import { ImagePlus, MessageSquare } from 'lucide-react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParking } from '../store/parking.ts'
import { track } from './analytics.ts'
import { draft, sendFeedback, type SendResult } from './feedback.ts'
import { shrinkImage } from './noteTool.ts'
import { toast } from './toast.ts'

const ERRORS: Record<Exclude<SendResult, 'ok'>, string> = {
  offline: 'Couldn’t send. Check your connection and try again. Your note stays here.',
  limit: 'You’ve reached the limit for now. Try again in an hour. Your note stays here.',
  server: 'Dodger’s server isn’t taking feedback right now. Try again later. Your note stays here.',
}

/** Send feedback: a few words and, if you like, a screenshot from Photos. Goes to the Dodger team, not your mail app. */
export function FeedbackSheet({ screen, onClose }: { screen: string; onClose: () => void }) {
  const [message, setMessageState] = useState(draft.message)
  const [image, setImageState] = useState(draft.image)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<Exclude<SendResult, 'ok'> | null>(null)
  const setMessage = (m: string) => setMessageState((draft.message = m))
  const setImage = (i: string | null) => setImageState((draft.image = i))
  const picker = useRef<HTMLInputElement>(null)
  const parked = useParking((s) => !!s.car)

  const pick = async (file: File | undefined) => {
    if (file) setImage(await shrinkImage(file))
  }

  const send = async () => {
    if (!message.trim()) return
    setBusy(true)
    setFailed(null)
    const result = await sendFeedback({ message: message.trim(), screen, image })
    setBusy(false)
    if (result !== 'ok') return setFailed(result)
    setMessage('')
    setImage(null)
    track('feedback_sent', { screen, screenshot: !!image, length: message.trim().length })
    toast({ content: 'Thanks. It’s with the Dodger team.' })
    onClose()
  }

  // On document.body: the You page it opens from is its own stacking context and would cover it.
  return createPortal(
    <div className="ask-backdrop feedback-backdrop" role="dialog" aria-modal="true" aria-labelledby="feedback-title" onClick={onClose}>
      <div className="ask-card report-card" onClick={(e) => e.stopPropagation()}>
        <span className="ask-icon off" aria-hidden>
          <MessageSquare size={20} strokeWidth={2.2} />
        </span>
        <h2 id="feedback-title">Send feedback</h2>
        <p className="hint">
          {parked
            ? 'We also get the app version, your phone type and the block you’re parked on. No GPS.'
            : 'We also get the app version and your phone type. No GPS.'}
        </p>
        <textarea
          className="report-note"
          rows={4}
          maxLength={2000}
          placeholder="What happened, or what should Dodger do?"
          aria-label="Your feedback"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {image ? (
          <div className="feedback-shot">
            <img src={image} alt="Your screenshot" />
            <button className="ghost small" onClick={() => setImage(null)}>
              Remove screenshot
            </button>
          </div>
        ) : (
          <button className="ghost small feedback-add" onClick={() => picker.current?.click()}>
            <ImagePlus size={16} aria-hidden />
            Add a screenshot
          </button>
        )}
        {failed && <p className="report-error">{ERRORS[failed]}</p>}
        <button className="primary big" disabled={!message.trim() || busy} onClick={send}>
          {busy ? 'Sending…' : 'Send feedback'}
        </button>
        <button className="ghost small" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>,
    document.body,
  )
}
