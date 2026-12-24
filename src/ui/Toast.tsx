import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { dismissToast, useToast, type Shown } from './toast.ts'

/** Draws the current toast (toast.ts), under the top bar, clear of the sheet. */
export function Toasts() {
  const t = useToast()
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {t && <ToastView key={t.id} t={t} />}
    </div>
  )
}

function ToastView({ t }: { t: Shown }) {
  const [leaving, setLeaving] = useState(false)
  const paused = useRef(false)

  useEffect(() => {
    let left = t.ms ?? (t.onTap ? 6000 : 4500)
    let last = Date.now()
    // Counts down only while not held or focused, so it doesn't vanish under a finger or a screen reader.
    const tick = setInterval(() => {
      const now = Date.now()
      if (!paused.current) left -= now - last
      last = now
      if (left <= 0) {
        clearInterval(tick)
        setLeaving(true)
      }
    }, 200)
    return () => clearInterval(tick)
  }, [t])

  const hold = (v: boolean) => () => void (paused.current = v)
  const props = {
    className: `toast${leaving ? ' leaving' : ''}${t.onTap ? ' tappable' : ''}`,
    onAnimationEnd: () => leaving && dismissToast(t.id),
    // A move, not an enter: a toast that appears under a pointer left resting there (after tapping Save spot with a
    // mouse) would otherwise never count down.
    onPointerMove: hold(true),
    onPointerLeave: hold(false),
    onFocus: hold(true),
    onBlur: hold(false),
  }
  if (!t.onTap)
    return (
      <div {...props}>
        <span className="toast-text">{t.content}</span>
      </div>
    )
  return (
    <button
      {...props}
      onClick={() => {
        dismissToast(t.id)
        t.onTap!()
      }}
    >
      <span className="toast-text">{t.content}</span>
      {t.tapLabel && <span className="sr-only">. {t.tapLabel}</span>}
      <ChevronRight size={18} aria-hidden className="toast-go" />
    </button>
  )
}
