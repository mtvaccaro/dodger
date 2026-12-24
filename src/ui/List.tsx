import { ChevronRight, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * Grouped rows on one rounded ground, split by hairlines (docs/design-system.md): settings, account actions,
 * reminder switches. Rows are 56 px tall with a title and an optional line under it that doesn't wrap.
 */
export function List({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="toggle-group" role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  )
}

function RowText({ title, sub }: { title: ReactNode; sub?: ReactNode }) {
  return (
    <span className="toggle-text">
      <b>{title}</b>
      {sub != null && <small>{sub}</small>}
    </span>
  )
}

/**
 * A row that opens something or runs an action. Goes somewhere: a chevron (the default). Runs an action:
 * pass its icon. tone="danger" for one that destroys data.
 */
export function ListRow({
  title,
  sub,
  onClick,
  href,
  icon: Icon = ChevronRight,
  tone,
}: {
  title: ReactNode
  sub?: ReactNode
  onClick?: () => void
  /** Opens in a new tab, leaving the app where it was. */
  href?: string
  icon?: LucideIcon | null
  tone?: 'danger'
}) {
  const cls = `toggle row-link${tone ? ` ${tone}` : ''}`
  const body = (
    <>
      <RowText title={title} sub={sub} />
      {Icon && <Icon size={18} aria-hidden />}
    </>
  )
  return href ? (
    <a className={cls} href={href} target="_blank" rel="noopener">
      {body}
    </a>
  ) : (
    <button type="button" className={cls} onClick={onClick}>
      {body}
    </button>
  )
}

/** A row with a switch. */
export function SwitchRow({
  title,
  sub,
  checked,
  disabled,
  onChange,
}: {
  title: ReactNode
  sub?: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <RowText title={title} sub={sub} />
    </label>
  )
}

/** One of a few big choices on a page, each its own card: Use my location, Pick it on the map. */
export function OptionRow({
  icon: Icon,
  title,
  sub,
  onClick,
}: {
  icon: LucideIcon
  title: ReactNode
  sub?: ReactNode
  onClick: () => void
}) {
  return (
    <button type="button" className="option-row" onClick={onClick}>
      <span className="option-icon" aria-hidden>
        <Icon size={20} />
      </span>
      <span className="option-text">
        <b>{title}</b>
        {sub != null && <span>{sub}</span>}
      </span>
      <ChevronRight size={18} aria-hidden />
    </button>
  )
}
