import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/** Height left showing when the sheet is slid down: the grab handle and the first line. */
const PEEK = 64
const DRAG_TO_SNAP = 50

type Props = {
  children: ReactNode
  /** The sheet opens again whenever this changes (a new screen in it). */
  screen: string
  /** How much of the map the sheet covers, for fitting the route above it. */
  onInset?: (px: number) => void
  /** No handle and no sliding: a card that stays put (driving, where it's already compact). */
  fixed?: boolean
}

/** Bottom sheet that slides down to a small tab (drag or tap the handle) so the map can be seen. */
export function Sheet({ children, screen, onInset, fixed }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const [downFor, setDownFor] = useState<string | null>(null)
  const down = !fixed && downFor === screen
  const [drag, setDrag] = useState<{ startY: number; dy: number } | null>(null)

  const inset = useRef(onInset)
  useLayoutEffect(() => {
    inset.current = onInset
  })
  useLayoutEffect(() => {
    if (!el.current) return
    const report = () => inset.current?.(down ? PEEK : (el.current?.offsetHeight ?? 0))
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el.current)
    return () => ro.disconnect()
  }, [down])

  const setDown = (v: boolean) => setDownFor(v ? screen : null)
  const end = () => {
    if (!drag) return
    if (Math.abs(drag.dy) < 6) setDown(!down)
    else if (drag.dy > DRAG_TO_SNAP) setDown(true)
    else if (drag.dy < -DRAG_TO_SNAP) setDown(false)
    setDrag(null)
  }

  const base = down ? `calc(100% - ${PEEK}px)` : '0px'
  const dy = drag ? (down ? Math.min(0, drag.dy) : Math.max(0, drag.dy)) : 0
  return (
    <div
      ref={el}
      className={`sheet${down ? ' down' : ''}${fixed ? ' fixed' : ''}`}
      style={{ transform: `translateY(calc(${base} + ${dy}px))`, transition: drag ? 'none' : undefined }}
    >
      {!fixed && (
        <button
          className="grabber"
          aria-label={down ? 'Show panel' : 'Hide panel'}
          aria-expanded={!down}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            setDrag({ startY: e.clientY, dy: 0 })
          }}
          onPointerMove={(e) => drag && setDrag({ ...drag, dy: e.clientY - drag.startY })}
          onPointerUp={end}
          onPointerCancel={() => setDrag(null)}
        >
          <span />
        </button>
      )}
      {children}
    </div>
  )
}
