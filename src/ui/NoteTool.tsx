import { ImagePlus, Mic, MicOff, NotebookPen, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { captureScreen, noteContext, sendNote, shrinkImage, useNotesOn } from './noteTool.ts'
import { toast } from './toast.ts'

type Recognition = {
  continuous: boolean
  interimResults: boolean
  lang: string
  start: () => void
  stop: () => void
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}
const SpeechRecognition = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition })
const Recognizer = SpeechRecognition.SpeechRecognition ?? SpeechRecognition.webkitSpeechRecognition

/** Matt's Note tool (noteTool.ts): a tab on the left edge of every screen, on his phone only. */
export function NoteTool() {
  const on = useNotesOn()
  const [open, setOpen] = useState<{ context: string[] } | null>(null)
  if (!on) return null
  return (
    <div className="note-ui">
      {!open && (
        <button className="note-tab" aria-label="Write a note about this screen" onClick={() => setOpen({ context: noteContext() })}>
          <NotebookPen size={18} strokeWidth={2.2} />
        </button>
      )}
      {open && <NoteSheet context={open.context} onClose={() => setOpen(null)} />}
    </div>
  )
}

function NoteSheet({ context, onClose }: { context: string[]; onClose: () => void }) {
  const [text, setText] = useState('')
  const [shot, setShot] = useState<string | null | 'pending'>('pending')
  const [photos, setPhotos] = useState<string[]>([])
  const [listening, setListening] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const rec = useRef<Recognition | null>(null)
  const base = useRef('')
  const file = useRef<HTMLInputElement>(null)

  // Draw the screen as it was when the tab was tapped; the sheet itself is left out of the picture.
  useEffect(() => {
    let live = true
    captureScreen().then((s) => live && setShot(s))
    return () => {
      live = false
      rec.current?.stop()
    }
  }, [])

  const dictate = () => {
    if (listening) return rec.current?.stop()
    if (!Recognizer) return
    const r = new Recognizer()
    r.continuous = true
    r.interimResults = true
    r.lang = 'en-US'
    base.current = text ? `${text.trimEnd()} ` : ''
    r.onresult = (e) => {
      let said = ''
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript
      setText(base.current + said)
    }
    r.onend = () => setListening(false)
    r.onerror = () => setListening(false)
    rec.current = r
    r.start()
    setListening(true)
  }

  const addPhotos = async (files: FileList | null) => {
    const picked = await Promise.all([...(files ?? [])].slice(0, 2).map((f) => shrinkImage(f)))
    setPhotos((p) => [...p, ...picked.filter((x): x is string => !!x)].slice(0, 2))
  }

  const images = [...(typeof shot === 'string' ? [shot] : []), ...photos]
  const send = async () => {
    rec.current?.stop()
    setBusy(true)
    setFailed(false)
    const ok = await sendNote(text, images, context)
    setBusy(false)
    if (!ok) return setFailed(true)
    toast({ content: 'Added to your UX notes.' })
    onClose()
  }

  return (
    <div className="ask-backdrop" role="dialog" aria-modal="true" aria-labelledby="note-title">
      <div className="ask-card note-card">
        <div className="note-head">
          <h2 id="note-title">Note</h2>
          <button className="ghost small" onClick={onClose}>
            Cancel
          </button>
        </div>
        <div className="note-shots">
          {shot === 'pending' && <div className="note-shot pending">Capturing…</div>}
          {images.map((src, i) => (
            <div className="note-shot" key={src.slice(-40) + i}>
              <img src={src} alt="" />
              <button
                aria-label="Remove picture"
                onClick={() => (i === 0 && typeof shot === 'string' ? setShot(null) : setPhotos((p) => p.filter((x) => x !== src)))}
              >
                <X size={14} />
              </button>
            </div>
          ))}
          {photos.length < 2 && (
            <button className="note-shot add" onClick={() => file.current?.click()}>
              <ImagePlus size={20} />
              <span>Photo</span>
            </button>
          )}
          <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
        </div>
        <div className="note-input">
          <textarea
            rows={4}
            placeholder={Recognizer ? 'Type, or tap the mic to talk' : 'Type, or use the mic on your keyboard'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {Recognizer && (
            <button className={`note-mic${listening ? ' on' : ''}`} aria-label={listening ? 'Stop dictating' : 'Dictate'} onClick={dictate}>
              {listening ? <MicOff size={20} /> : <Mic size={20} />}
            </button>
          )}
        </div>
        <p className="note-context">{context[0]}</p>
        {failed && <p className="report-error">Couldn’t send. Check your connection and try again.</p>}
        <button className="primary big" disabled={busy || shot === 'pending' || (!text.trim() && !images.length)} onClick={send}>
          {busy ? 'Sending…' : 'Send to UX notes'}
        </button>
      </div>
    </div>
  )
}
