import { SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DEFAULTS, onTune, resetTune, setTune, tune, tuneDiff, type TuneKey, type Tuning } from './tuning.ts'
import type { DecorStats } from './world.ts'

/** One control: a slider (with min, max, step and how to show the value), a choice, a switch, or a text field. */
type Control =
  | {
      key: TuneKey
      label: string
      min: number
      max: number
      step: number
      fmt?: 'pct' | 'm' | 'x' | 'deg' | 'mph' | 'h' | 'd' | 'n'
    }
  | { key: TuneKey; label: string; options: readonly string[] }
  | { key: TuneKey; label: string; toggle: true }
  | { key: TuneKey; label: string; text: string }

type Section = { title: string; note?: string; closed?: boolean; controls: Control[] }
type Tab = { title: string; stats?: boolean; sections: Section[] }

const TABS: Tab[] = [
  {
    title: 'Holidays',
    stats: true,
    sections: [
      {
        title: "What's showing",
        controls: [
          {
            key: 'holiday',
            label: 'Holiday',
            options: ['auto', 'winter', 'hanukkah', 'halloween', 'july4', 'easter', 'off'],
          },
          { key: 'hanukkahNight', label: 'Hanukkah night (0 = calendar)', min: 0, max: 8, step: 1, fmt: 'n' },
          { key: 'previewDate', label: 'Pretend today is', text: 'YYYY-MM-DD' },
        ],
      },
      {
        title: 'Windows',
        note: 'Each floor of a row house is one household and decides on its own.',
        controls: [
          { key: 'windowRateRow', label: 'Row house floors decorated', min: 0, max: 1, step: 0.01, fmt: 'pct' },
          { key: 'windowRateApt', label: 'Apartment floors decorated', min: 0, max: 1, step: 0.01, fmt: 'pct' },
          { key: 'menorahShare', label: 'Menorahs instead of trees', min: 0, max: 1, step: 0.05, fmt: 'pct' },
          { key: 'treeStrandShare', label: 'Tree windows with lights', min: 0, max: 1, step: 0.05, fmt: 'pct' },
          { key: 'menorahStrandShare', label: 'Menorah windows with lights', min: 0, max: 1, step: 0.05, fmt: 'pct' },
        ],
      },
      {
        title: 'Doors and stoops',
        controls: [
          { key: 'wreathShare', label: 'Doors with a wreath', min: 0, max: 1, step: 0.05, fmt: 'pct' },
          { key: 'doorLightsShare', label: 'Wreathed doors with lights', min: 0, max: 1, step: 0.05, fmt: 'pct' },
          { key: 'railLightsShare', label: 'Stoops with rail lights', min: 0, max: 1, step: 0.02, fmt: 'pct' },
          { key: 'hanukkahRailShare', label: 'Stoops with blue lights', min: 0, max: 1, step: 0.02, fmt: 'pct' },
          { key: 'pumpkinShare', label: 'Stoops with pumpkins', min: 0, max: 1, step: 0.05, fmt: 'pct' },
        ],
      },
      {
        title: 'Look',
        closed: true,
        controls: [
          { key: 'bulbSize', label: 'Bulb size', min: 0.1, max: 1.5, step: 0.02, fmt: 'm' },
          { key: 'lightsBrightness', label: 'Light brightness', min: 0.2, max: 2, step: 0.05, fmt: 'x' },
          { key: 'porchGlow', label: 'Porch glow', min: 0, max: 1.5, step: 0.05, fmt: 'x' },
          { key: 'lampOffShare', label: 'Tree rooms with lamps off', min: 0, max: 1, step: 0.05, fmt: 'pct' },
          { key: 'treeSetbackMin', label: 'Tree setback, nearest', min: 0, max: 2, step: 0.05, fmt: 'm' },
          { key: 'treeSetbackMax', label: 'Tree setback, farthest', min: 0, max: 2.5, step: 0.05, fmt: 'm' },
          { key: 'treeOffCenterShare', label: 'Trees off to the side', min: 0, max: 1, step: 0.05, fmt: 'pct' },
        ],
      },
      {
        title: 'Dates',
        note: 'Month-day, inclusive. A range may wrap the new year.',
        closed: true,
        controls: [
          {
            key: 'winterStartAfterThanksgiving',
            label: 'Christmas starts, days after Thanksgiving',
            min: -14,
            max: 14,
            step: 1,
            fmt: 'd',
          },
          { key: 'winterEnd', label: 'Christmas ends', text: 'MM-DD' },
          { key: 'halloweenStart', label: 'Halloween starts', text: 'MM-DD' },
          { key: 'halloweenEnd', label: 'Halloween ends', text: 'MM-DD' },
          { key: 'july4Start', label: 'July 4th starts', text: 'MM-DD' },
          { key: 'july4End', label: 'July 4th ends', text: 'MM-DD' },
          { key: 'easterDaysBefore', label: 'Easter, days before', min: 0, max: 40, step: 1, fmt: 'd' },
          { key: 'easterDaysAfter', label: 'Easter, days after', min: 0, max: 14, step: 1, fmt: 'd' },
        ],
      },
    ],
  },
  {
    title: 'Light',
    sections: [
      {
        title: 'Time and weather',
        note: "Dawn and dusk follow today's real sunrise and sunset. Anything but auto wins over the URL's ?sky= and ?weather=.",
        controls: [
          { key: 'sky', label: 'Time of day', options: ['auto', 'dawn', 'day', 'dusk', 'night', 'custom'] },
          { key: 'skyHour', label: 'Custom hour', min: 0, max: 23.75, step: 0.25, fmt: 'h' },
          { key: 'weather', label: 'Weather', options: ['auto', 'clear', 'cloudy', 'rain', 'snow', 'fog'] },
          { key: 'precipDensity', label: 'Rain or snow density', min: 0, max: 3, step: 0.1, fmt: 'x' },
          { key: 'fogDistance', label: 'Fog distance', min: 0.3, max: 3, step: 0.05, fmt: 'x' },
          { key: 'exposure', label: 'Exposure', min: 0.4, max: 2, step: 0.05, fmt: 'x' },
        ],
      },
      {
        title: 'Windows and shops',
        controls: [
          { key: 'windowGlow', label: 'Lit window glow', min: 0, max: 2, step: 0.05, fmt: 'x' },
          { key: 'litWindowShare', label: 'Windows with a light on (reload)', min: 0, max: 1, step: 0.02, fmt: 'pct' },
          { key: 'homeLitShare', label: 'Home windows lit (reload)', min: 0, max: 1, step: 0.05, fmt: 'pct' },
          { key: 'storeGlow', label: 'Open storefront glow', min: 0, max: 1.5, step: 0.05, fmt: 'x' },
          { key: 'shopsOpenLate', label: 'Shops open after 10 pm', min: 0, max: 1, step: 0.05, fmt: 'pct' },
        ],
      },
    ],
  },
  {
    title: 'Camera',
    sections: [
      {
        title: 'Chase camera',
        controls: [
          { key: 'cameraBack', label: 'Distance behind the car', min: 5, max: 30, step: 0.5, fmt: 'm' },
          { key: 'cameraHeight', label: 'Height', min: 1.5, max: 20, step: 0.1, fmt: 'm' },
          { key: 'cameraLookAhead', label: 'Looks ahead', min: 5, max: 60, step: 1, fmt: 'm' },
          {
            key: 'fov',
            label: 'Field of view (higher fits more street, smaller)',
            min: 40,
            max: 90,
            step: 1,
            fmt: 'deg',
          },
          { key: 'homeSwing', label: 'Turn toward home on arrival', min: 0, max: 1.5, step: 0.05, fmt: 'x' },
        ],
      },
      { title: 'Demo', controls: [{ key: 'demoSpeedMph', label: 'Demo speed', min: 3, max: 30, step: 1, fmt: 'mph' }] },
    ],
  },
  {
    title: 'Street',
    sections: [
      {
        title: 'Curbs',
        controls: [
          { key: 'calloutRange', label: 'Curb callouts appear from', min: 30, max: 300, step: 5, fmt: 'm' },
          { key: 'laneTint', label: 'Parking lane tint', min: 0, max: 0.6, step: 0.01, fmt: 'pct' },
        ],
      },
      {
        title: 'Scene',
        controls: [
          { key: 'streetTrees', label: 'Street trees', toggle: true },
          { key: 'drawDistance', label: 'Draw distance', min: 200, max: 900, step: 20, fmt: 'm' },
        ],
      },
    ],
  },
]

function show(v: number, fmt: string | undefined) {
  switch (fmt) {
    case 'pct':
      return `${Math.round(v * 100)}%`
    case 'm':
      return `${+v.toFixed(2)} m`
    case 'x':
      return `${v.toFixed(2)}×`
    case 'deg':
      return `${v}°`
    case 'mph':
      return `${v} mph`
    case 'h':
      return `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`
    case 'd':
      return `${v} d`
    default:
      return String(v)
  }
}

/**
 * The tuning panel (`?tune`): every adjustable detail of the drive view, applied live and kept on this device.
 * "Copy" puts the changed values on the clipboard as JSON, to send back as new defaults.
 */
export function TunePanel({ stats }: { stats: () => DecorStats | null }) {
  const [open, setOpen] = useState(true)
  const [, bump] = useState(0)
  const [s, setS] = useState<DecorStats | null>(null)
  const [copied, setCopied] = useState(false)
  const [tab, setTab] = useState(0)
  useEffect(() => onTune(() => bump((n) => n + 1)), [])
  // The parent re-renders with every HUD tick, so read the latest callback through a ref and keep one timer.
  const statsRef = useRef(stats)
  useEffect(() => {
    statsRef.current = stats
  })
  useEffect(() => {
    const id = setInterval(() => setS(statsRef.current()), 500)
    return () => clearInterval(id)
  }, [])

  if (!open)
    return (
      <button className="tune-fab" onClick={() => setOpen(true)} aria-label="Open tuning">
        <SlidersHorizontal size={18} />
      </button>
    )

  // Per 50 homes, about one Park Slope block face on both sides.
  const per = (n: number) => (s && s.houses ? Math.round((n / s.houses) * 50) : 0)
  const changed = Object.keys(tuneDiff()).length
  return (
    <div className="tune" onPointerDown={(e) => e.stopPropagation()}>
      <div className="tune-head">
        <b>Tuning</b>
        <span className="tune-sub">{changed ? `${changed} changed` : 'defaults'}</span>
        <button className="tune-x" onClick={() => setOpen(false)} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="tune-tabs" role="tablist">
        {TABS.map((t, i) => {
          const n = t.sections.flatMap((x) => x.controls).filter((c) => tune[c.key] !== DEFAULTS[c.key]).length
          return (
            <button
              key={t.title}
              role="tab"
              aria-selected={i === tab}
              className={i === tab ? 'on' : ''}
              onClick={() => setTab(i)}
            >
              {t.title}
              {n > 0 && <i>{n}</i>}
            </button>
          )
        })}
      </div>
      {TABS[tab].stats && s && (
        <div className="tune-stats">
          <div className="tune-big">
            <b>{per(s.trees + s.menorahs)}</b> decorated windows per block
          </div>
          <div className="tune-sub">
            {per(s.trees)} trees · {per(s.menorahs)} menorahs · {per(s.strands)} with lights · {per(s.wreaths)} wreaths
            · {per(s.rails)} stoop lights
          </div>
          <div className="tune-sub">
            A block is 50 homes, both sides. From the car only windows with lights read; trees show up close.
          </div>
        </div>
      )}
      <div className="tune-body">
        {TABS[tab].sections.map((sec) => (
          <details key={`${tab}-${sec.title}`} open={!sec.closed}>
            <summary>{sec.title}</summary>
            {sec.note && <p className="tune-note">{sec.note}</p>}
            {sec.controls.map((c) => (
              <Row key={c.key} c={c} />
            ))}
          </details>
        ))}
      </div>
      <div className="tune-foot">
        <button
          onClick={() => {
            void navigator.clipboard.writeText(JSON.stringify(tuneDiff(), null, 2))
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? 'Copied' : 'Copy changes'}
        </button>
        <button onClick={() => resetTune()} disabled={!changed}>
          Reset all
        </button>
      </div>
    </div>
  )
}

function Row({ c }: { c: Control }) {
  const v = tune[c.key]
  const dirty = v !== DEFAULTS[c.key]
  const set = (x: Tuning[TuneKey]) => setTune({ [c.key]: x } as Partial<Tuning>)
  const reset = dirty ? (
    <button
      className="tune-reset"
      onClick={() => resetTune([c.key])}
      title={`Reset to ${String(DEFAULTS[c.key]) || 'blank'}`}
    >
      ↺
    </button>
  ) : null
  if ('options' in c)
    return (
      <label className="tune-row">
        <span>{c.label}</span>
        {reset}
        <select value={String(v)} onChange={(e) => set(e.target.value as Tuning[TuneKey])}>
          {c.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    )
  if ('toggle' in c)
    return (
      <label className="tune-row">
        <span>{c.label}</span>
        {reset}
        <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} />
      </label>
    )
  // Keyed by the value so a reset elsewhere replaces the draft.
  if ('text' in c) return <TextRow key={String(v)} c={c} v={String(v)} reset={reset} />
  return (
    <div className="tune-row slider">
      <span>{c.label}</span>
      {reset}
      <b className={dirty ? 'dirty' : ''}>{show(v as number, c.fmt)}</b>
      <input
        type="range"
        min={c.min}
        max={c.max}
        step={c.step}
        value={v as number}
        onChange={(e) => set(Number(e.target.value))}
      />
    </div>
  )
}

/** A text field that applies on Enter or blur, and only if it matches the pattern (or is blank where blank means "unset"). */
function TextRow({
  c,
  v,
  reset,
}: {
  c: { key: TuneKey; label: string; text: string }
  v: string
  reset: React.ReactNode
}) {
  const [draft, setDraft] = useState(v)
  const ok = c.text === 'MM-DD' ? /^\d{2}-\d{2}$/.test(draft) : draft === '' || /^\d{4}-\d{2}-\d{2}$/.test(draft)
  const commit = () => ok && setTune({ [c.key]: draft } as Partial<Tuning>)
  return (
    <label className="tune-row">
      <span>{c.label}</span>
      {reset}
      <input
        className={ok ? '' : 'bad'}
        value={draft}
        placeholder={c.text}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  )
}
