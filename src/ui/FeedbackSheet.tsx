import { ImagePlus, MessageSquare, WifiOff } from 'lucide-react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParking } from '../store/parking.ts'
import { track } from './analytics.ts'
import { AskDialog } from './Ask.tsx'
import { Button } from './Button.tsx'
import { Callout } from './Callout.tsx'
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
    <AskDialog
      icon={MessageSquare}
      tone="off"
      title="Send feedback"
      titleId="feedback-title"
      className="report-card"
      backdropClassName="feedback-backdrop"
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" size="lg" disabled={!message.trim() || busy} onClick={send}>
            {busy ? 'Sending…' : 'Send feedback'}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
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
          <Button variant="quiet" onClick={() => setImage(null)}>
            Remove screenshot
          </Button>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => picker.current?.click()}>
          <ImagePlus size={18} aria-hidden />
          Add a screenshot
        </Button>
      )}
      {failed && <Callout tone="alert" icon={WifiOff} title={ERRORS[failed]} />}
    </AskDialog>,
    document.body,
  )
}
