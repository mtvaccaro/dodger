import { ImagePlus, Mic, Pencil, Send, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { captureScreen, noteContext, sendNote, shrinkImage, useNotesOn } from './noteTool.ts'
import { toast } from './toast.ts'

type Recognition = {
  continuous: boolean
  interimResults: boolean
  lang: string
  start: () => void
  stop: () => void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}
const W = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
const Recognizer = W.SpeechRecognition ?? W.webkitSpeechRecognition

type Capture = { mode: 'voice' | 'text'; context: string[] }

/**
 * Matt's Note tool (noteTool.ts), on his phone only. Two buttons on the left edge: the mic starts listening and the
 * pencil opens a text field. Either one draws the screen at that moment, and a slim bar at the bottom holds the note,
 * so the screen being noted stays in view.
 */
export function NoteTool() {
  const on = useNotesOn()
  const [capture, setCapture] = useState<Capture | null>(null)
  if (!on) return null
  const start = (mode: Capture['mode']) => setCapture({ mode, context: noteContext() })
  return (
    <div className="note-ui">
      {!capture && (
        <div className="note-edge">
          <button aria-label="Dictate a note about this screen" onClick={() => start('voice')}>
            <Mic size={18} strokeWidth={2.2} />
          </button>
          <button aria-label="Type a note about this screen" onClick={() => start('text')}>
            <Pencil size={17} strokeWidth={2.2} />
          </button>
        </div>
      )}
      {capture && <NoteBar capture={capture} onClose={() => setCapture(null)} />}
    </div>
  )
}

/** How far the keyboard pushes up from the bottom of the layout viewport (iPhone doesn't resize for it). */
function useKeyboardInset() {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setInset(Math.max(0, innerHeight - vv.height - vv.offsetTop))
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    update()
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return inset
}

function NoteBar({ capture, onClose }: { capture: Capture; onClose: () => void }) {
  const voice = capture.mode === 'voice' && !!Recognizer
  const [text, setText] = useState('')
  const [shot, setShot] = useState<string | null | 'pending'>('pending')
  const [photos, setPhotos] = useState<string[]>([])
  const [listening, setListening] = useState(voice)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const rec = useRef<Recognition | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const inset = useKeyboardInset()

  /** Starts the recognizer; the caller says it's listening. */
  const startRecognizer = () => {
    if (!Recognizer) return
    const r = new Recognizer()
    r.continuous = true
    r.interimResults = true
    r.lang = 'en-US'
    const before = input.current?.value ? `${input.current.value.trimEnd()} ` : ''
    r.onresult = (e) => {
      let said = ''
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript
      setText(before + said)
    }
    // Only the recognizer in use turns the mic off; one stopped on the way out says nothing.
    r.onend = r.onerror = () => {
      if (rec.current === r) setListening(false)
    }
    rec.current = r
    r.start()
  }
  const listen = () => {
    if (!Recognizer) return input.current?.focus()
    startRecognizer()
    setListening(true)
  }
  const stopListening = () => rec.current?.stop()

  // Draw the screen as it is now (the bar is left out), then start listening or typing.
  useEffect(() => {
    let live = true
    captureScreen().then((s) => live && setShot(s))
    if (voice) startRecognizer()
    else input.current?.focus()
    return () => {
      live = false
      const r = rec.current
      rec.current = null
      r?.stop()
    }
    // Once, when the bar opens (voice doesn't change while it's open).
  }, [voice])

  const addPhotos = async (files: FileList | null) => {
    const picked = await Promise.all([...(files ?? [])].slice(0, 2).map((f) => shrinkImage(f)))
    setPhotos((p) => [...p, ...picked.filter((x): x is string => !!x)].slice(0, 2))
  }

  const images = [...(typeof shot === 'string' ? [shot] : []), ...photos]
  const canSend = !busy && shot !== 'pending' && (!!text.trim() || images.length > 0)
  const send = async () => {
    stopListening()
    setBusy(true)
    setFailed(false)
    const ok = await sendNote(text, images, capture.context)
    setBusy(false)
    if (!ok) return setFailed(true)
    toast({ content: 'Added to your UX notes.' })
    onClose()
  }

  return (
    <div className="note-bar" style={{ bottom: inset }} role="group" aria-label="Note about this screen">
      {failed && <p className="note-failed">Couldn’t send. Try again.</p>}
      <div className="note-row">
        <div className="note-thumb" aria-label={shot === 'pending' ? 'Capturing the screen' : 'Screen captured'}>
          {shot === 'pending' ? <span className="note-spin" /> : typeof shot === 'string' ? <img src={shot} alt="" /> : null}
        </div>
        <textarea
          ref={input}
          rows={1}
          className="note-text"
          placeholder={listening ? 'Listening…' : 'What’s wrong here?'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {Recognizer && (
          <button
            className={`note-icon${listening ? ' live' : ''}`}
            aria-label={listening ? 'Stop listening' : 'Dictate'}
            onClick={listening ? stopListening : listen}
          >
            <Mic size={18} />
          </button>
        )}
        <button className="note-icon" aria-label="Attach a photo" onClick={() => file.current?.click()}>
          <ImagePlus size={18} />
          {photos.length > 0 && <i>{photos.length}</i>}
        </button>
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
      </div>
      <div className="note-row actions">
        <button className="note-cancel" aria-label="Cancel note" onClick={onClose}>
          <X size={16} /> Cancel
        </button>
        <button className="note-send" disabled={!canSend} onClick={send}>
          <Send size={16} /> {busy ? 'Sending…' : 'Send'}
        </button>
      </div>
    </div>
  )
}
