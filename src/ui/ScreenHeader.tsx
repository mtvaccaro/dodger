import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './Button'

/**
 * The top of every panel and sheet: one title size, and one way out (docs/design-system.md).
 *
 * - onBack: a panel you went into from a list (You → Reminders, Route options from Home). A chevron on the left.
 * - onClose: a sheet laid over what you were doing (Reminders from the parked card, Report). Done on the right.
 *
 * Pass one or the other. Full-screen steps (onboarding, install, asks) use BackButton above their headline instead.
 */
export function ScreenHeader({
  title,
  id,
  onBack,
  onClose,
  closeLabel = 'Done',
}: {
  title: ReactNode
  id?: string
  onBack?: () => void
  onClose?: () => void
  closeLabel?: string
}) {
  return (
    <header className={`screen-header${onBack ? ' has-back' : ''}`}>
      {onBack && <BackButton onClick={onBack} />}
      <h2 id={id}>{title}</h2>
      {onClose && (
        <Button variant="quiet" onClick={onClose}>
          {closeLabel}
        </Button>
      )}
    </header>
  )
}

/** The chevron that goes back a step. `onMap` gives it a solid ground where it sits over the map. */
export function BackButton({ onClick, onMap = false }: { onClick: () => void; onMap?: boolean }) {
  return (
    <Button variant="icon" className={`btn-back${onMap ? ' on-map' : ''}`} aria-label="Back" onClick={onClick}>
      <ChevronLeft size={24} />
    </Button>
  )
}
