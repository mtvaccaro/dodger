import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

/**
 * Dodger's one button. Every control that runs an action uses it; see docs/design-system.md.
 *
 * - primary: the one thing to do on a screen (white). tone="signal" makes it yellow (move soon),
 *   tone="danger" red (delete for good).
 * - secondary: a second real choice beside a primary (gray, outlined).
 * - quiet: a lesser action as text: Not now, Cancel, Moved the car. Still 48 px tall.
 *   tone="danger" reads red (Turn off reminders).
 * - link: underlined text inside a sentence. Only inside running text.
 * - icon: a round 48 px button holding one icon, no fill; needs aria-label.
 * - square: one icon on secondary's fill and outline, as wide as it is tall, beside other buttons in a row
 *   (Replay, the drive's view switches). aria-pressed="true" shows it as on. Needs aria-label.
 *
 * All are pill shaped, at least 48 px tall (56 with size="lg"), and dim in place when disabled.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'link' | 'icon' | 'square'
export type ButtonTone = 'default' | 'signal' | 'danger'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  tone?: ButtonTone
  size?: 'md' | 'lg'
  /** Full width of its column. */
  block?: boolean
  children?: ReactNode
}

function buttonClass({
  variant = 'secondary',
  tone = 'default',
  size = 'md',
  block = false,
  className,
}: Pick<ButtonProps, 'variant' | 'tone' | 'size' | 'block' | 'className'>): string {
  return [
    'btn',
    `btn-${variant}`,
    tone !== 'default' && `btn-${tone}`,
    size === 'lg' && 'btn-lg',
    block && 'btn-block',
    className,
  ]
    .filter(Boolean)
    .join(' ')
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, tone, size, block, className, type = 'button', ...rest },
  ref,
) {
  return <button ref={ref} type={type} className={buttonClass({ variant, tone, size, block, className })} {...rest} />
})
