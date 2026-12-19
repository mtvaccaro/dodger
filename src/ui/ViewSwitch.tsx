/** The drive's two views: the map, or the 3D street. Same route either way. */
export type DriveViewKind = 'map' | '3d'

export function ViewSwitch({
  view,
  onChange,
  className = '',
}: {
  view: DriveViewKind
  onChange: (v: DriveViewKind) => void
  className?: string
}) {
  return (
    <div className={`view-switch ${className}`} role="radiogroup" aria-label="Drive view">
      {(['map', '3d'] as const).map((v) => (
        <button key={v} role="radio" aria-checked={view === v} onClick={() => view !== v && onChange(v)}>
          {v === 'map' ? 'Map' : '3D'}
        </button>
      ))}
    </div>
  )
}
