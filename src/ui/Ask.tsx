import { CircleCheck, type LucideIcon } from 'lucide-react'
import type { FormEventHandler, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import welcomeMap from './brand/welcome-map.svg'
import { Callout } from './Callout.tsx'
import { BackButton } from './ScreenHeader.tsx'

type Tone = 'go' | 'good' | 'off'

type AskProps = {
  icon: LucideIcon
  /** go: an ask to say yes to. good: done. off: blocked or turned off. */
  tone?: Tone
  title: ReactNode
  titleId: string
  /** What just happened, at the top (SpotSaved). */
  lead?: ReactNode
  /** Body text and fields. */
  children?: ReactNode
  /** The buttons: one primary, then quiet ones. Sit at the bottom, in reach of a thumb. */
  actions: ReactNode
  /** A small line under the buttons. */
  foot?: ReactNode
  className?: string
}

function AskIcon({ icon: Icon, tone = 'go', size }: { icon: LucideIcon; tone?: Tone; size: number }) {
  return (
    <span className={`ask-icon ${tone}`} aria-hidden>
      <Icon size={size} strokeWidth={2.2} />
    </span>
  )
}

/**
 * A full-screen ask: install, reminders after Save spot, the account (docs/design-system.md). Welcome's map art and
 * the icon fill the top of the screen; the words and buttons sit at the bottom. A form (sign-in) passes onSubmit.
 */
export function AskScreen({
  icon,
  tone,
  title,
  titleId,
  lead,
  children,
  actions,
  foot,
  className,
  onBack,
  onSubmit,
}: AskProps & { onBack?: () => void; onSubmit?: FormEventHandler<HTMLFormElement> }) {
  const body = (
    <>
      {onBack && <BackButton onClick={onBack} />}
      {lead}
      <div className="ask-visual">
        <img src={welcomeMap} alt="" aria-hidden />
        <AskIcon icon={icon} tone={tone} size={32} />
      </div>
      <h1 id={titleId}>{title}</h1>
      {children}
      <div className="ask-actions">{actions}</div>
      {foot && <p className="hint small ask-foot">{foot}</p>}
    </>
  )
  return (
    <div
      className={`app ask-screen${className ? ` ${className}` : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      {onSubmit ? (
        <form className="ask-screen-card" noValidate onSubmit={onSubmit}>
          {body}
        </form>
      ) : (
        <div className="ask-screen-card">{body}</div>
      )}
    </div>
  )
}

/**
 * The same ask as a card over what you were doing, for a question that shouldn't take you away from it: location,
 * This looks wrong, Parked on…?. Tapping outside closes it when onClose is given. It renders on document.body, so a
 * page's stacking (the tab bar over Home) and its heading styles can't reach it.
 */
export function AskDialog({
  icon,
  tone,
  title,
  titleId,
  lead,
  children,
  actions,
  foot,
  className,
  backdropClassName,
  onClose,
}: AskProps & { onClose?: () => void; backdropClassName?: string }) {
  return createPortal(
    <div
      className={`ask-backdrop${backdropClassName ? ` ${backdropClassName}` : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div className={`ask-card${className ? ` ${className}` : ''}`} onClick={(e) => e.stopPropagation()}>
        {lead}
        <AskIcon icon={icon} tone={tone} size={22} />
        <h2 id={titleId}>{title}</h2>
        {children}
        <div className="ask-actions">{actions}</div>
        {foot && <p className="hint small ask-foot">{foot}</p>}
      </div>
    </div>,
    document.body,
  )
}

/** The lead for an ask right after Save spot: the spot is saved, and its move time. */
export function SpotSaved({ moveBy }: { moveBy: string }) {
  return (
    <Callout tone="good" icon={CircleCheck} title="Spot saved">
      Move by {moveBy}.
    </Callout>
  )
}
