import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type Tone = 'info' | 'good' | 'warn' | 'alert'

type Props = {
  tone: Tone
  icon: LucideIcon
  /** The one thing to know, in a few words. */
  title: ReactNode
  /** Why, or what to do about it. */
  children?: ReactNode
}

/** A tinted box for things worth stopping on: an icon in the tone's color, a bold line, and an optional detail. */
export function Callout({ tone, icon: Icon, title, children }: Props) {
  return (
    <div className={`callout ${tone}`} role={tone === 'alert' ? 'alert' : undefined}>
      <span className="callout-icon" aria-hidden>
        <Icon size={16} strokeWidth={2.4} />
      </span>
      <div className="callout-body">
        <p className="callout-title">{title}</p>
        {children && <div className="callout-text">{children}</div>}
      </div>
    </div>
  )
}
