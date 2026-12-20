import { Callout } from './Callout.tsx'
import {
  Box,
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  Flag,
  Footprints,
  Map as MapIcon,
  MapPinned,
  Sparkles,
  SlidersHorizontal,
  TrendingDown,
  X,
} from 'lucide-react'
import type { Curb, DriveStep } from '../engine/steps.ts'
import type { BlockFace } from '../engine/types.ts'
import { band, fmtScore } from '../engine/grade.ts'
import { SCORE_COLOR } from './colors.ts'
import type { DriveViewKind } from './ViewSwitch.tsx'
import type { Turn } from '../engine/line.ts'
import { useState } from 'react'
import { REASON_LABEL, fmtMeter, fmtRule, fmtStretchEnd, fmtTime, fmtWalk, fmtWhen, fmtWhenShort } from './format.ts'

type Props = {
  steps: DriveStep[]
  at: number
  byId: Map<string, BlockFace>
  showList: boolean
  onStep: (i: number) => void
  onShowList: (v: boolean) => void
  onPark: (faceId: string) => void
  onEnd: () => void
  /** Change where to park near, what matters most, or when, and plan again. */
  onOptions?: () => void
  /** How far along the drive you are, from GPS, when you're on the route. */
  progressM?: number | null
  /** e.g. "Off the route" */
  notice?: string | null
  /** Plan the next stretch of the drive; absent for a preview. */
  onMore?: () => void
  extending?: boolean
  /** Reached the end of the route without parking: offer to plan more blocks, or end the drive. */
  ended?: boolean
  /** Map or 3D, and switching between them. */
  view?: { kind: DriveViewKind; onChange: (v: DriveViewKind) => void }
  /** When the route came back empty: plan again with farther blocks, or with any length of stay. Absent for a preview. */
  retry?: { farther: boolean; shorter: boolean; onRetry: (change: 'farther' | 'shorter') => void }
}

/** The drive, one block at a time: where to go next, which curb to look at, and what to do if it's full. */
export function DriveGuide({
  steps,
  at,
  byId,
  showList,
  onStep,
  onShowList,
  onPark,
  onEnd,
  onOptions,
  progressM,
  notice,
  onMore,
  extending,
  ended,
  view,
  retry,
}: Props) {
  // On the map the drawer opens to a short bar, so the map stays in view; Details shows the rest.
  const [opened, setOpen] = useState(false)
  if (!steps.length)
    return (
      <>
        <h2>No legal spots on this route</h2>
        <p className="hint">Every block within your walk is too short, swept too soon or off limits.</p>
        {retry?.farther && (
          <button className="primary" onClick={() => retry.onRetry('farther')}>
            Search farther blocks
          </button>
        )}
        {retry?.shorter && (
          <button className={retry.farther ? undefined : 'primary'} onClick={() => retry.onRetry('shorter')}>
            Allow shorter stays
          </button>
        )}
        {onOptions && <button onClick={onOptions}>Route options</button>}
        <button className="ghost small" onClick={onEnd}>
          Back
        </button>
      </>
    )

  if (ended && onMore)
    return (
      <div className="driving drive-end">
        <div className="drive-end-head">
          <span className="drive-end-mark" aria-hidden>
            <Flag size={22} strokeWidth={2.4} />
          </span>
          <div className="drive-end-text">
            <h2>End of the route</h2>
            <p className="hint">Dodger can plan more blocks from here.</p>
          </div>
        </div>
        {notice && <p className="drive-notice">{notice}</p>}
        <div className="drive-end-buttons">
          <button className="primary" disabled={extending} onClick={onMore}>
            {extending ? 'Planning more blocks…' : 'Keep looking'}
          </button>
          <button disabled={extending} onClick={onEnd}>
            End drive
          </button>
        </div>
      </div>
    )

  if (showList)
    return (
      <>
        <div className="row-between">
          <h2>Every block, in driving order</h2>
          <button className="ghost small" onClick={() => onShowList(false)}>
            Back
          </button>
        </div>
        <ol className="stops">
          {steps.map((s, i) => {
            const f = byId.get(s.stops[0].faceId)!
            const head = i === 0 || band(steps[i - 1].score) !== band(s.score)
            return (
              <li
                key={s.n}
                className={`${i === at ? 'current' : ''} ${head ? 'first-in-bucket' : ''}`}
                // onStep also closes the list.
                onClick={() => onStep(i)}
              >
                {head && <span className="bucket-head">{bandLabel(band(s.score))}</span>}
                <span className="pill">{s.n}</span>
                <span className="stop-main">
                  {f.name}
                  <small>
                    {f.from} → {f.to} · {fmtWalk(s.walkMinutes)}
                    {s.stops.every((x) => x.meter) && ' · metered'}
                  </small>
                </span>
                <span className="grade" style={{ background: SCORE_COLOR[band(s.score)] }}>
                  {fmtScore(s.score)}
                </span>
              </li>
            )
          })}
        </ol>
      </>
    )

  const s = steps[at]
  const face = byId.get(s.stops[0].faceId)!
  const stretch = s.stops.find((x) => x.stretch)?.stretch
  const swept = s.stops.find((x) => x.justSweptUntil)?.justSweptUntil
  const metered = s.stops.find((x) => x.meter)
  // When only one of two curbs is metered, say which.
  const meteredSide =
    metered && s.stops.some((x) => !x.meter) ? s.sides.find((x) => x.faceId === metered.faceId)?.side : null
  const last = at === steps.length - 1
  const move = maneuvers(s, progressM ?? null)
  const here = move.arrived
  const note = milestone(steps, at)
  const curbs = s.curbs ?? legacyCurbs(s)
  // In 3D the street view's top card says where to turn and which curbs to check, so the drawer stays one row (Parked
  // here) until Details opens it: the street keeps most of the screen.
  const in3d = view?.kind === '3d'
  const open = opened
  const block = capitalize(blockLabel(face))
  const callouts = (
    <>
      {stretch && (
        <Callout tone="warn" icon={MapPinned} title={`Park ${fmtStretchEnd(stretch, face)}`}>
          The rest of this block has {stretch.avoided.map(fmtRule).join('; ')}.
        </Callout>
      )}
      {swept && (
        <Callout tone="good" icon={Sparkles} title="Just swept">
          Stay in the car until {fmtTime(swept)}, then it's good.
        </Callout>
      )}
      {metered?.meter && (
        <Callout
          tone="warn"
          icon={CircleDollarSign}
          title={meteredSide ? `The ${meteredSide} side is metered` : 'Metered: pay to park'}
        >
          {fmtMeter(metered.meter)}
        </Callout>
      )}
    </>
  )
  const sides = (
    <div className={here ? 'sides now' : 'sides'}>
      {curbs.map((c) => (
        <CurbBox key={c.side} curb={c} />
      ))}
    </div>
  )
  return (
    <div className={`driving${open ? ' open' : ''}${in3d ? ' in3d' : ''}`}>
      {(!in3d || open) && (
        <div className="drive-head">
          {onOptions && (
            <button className="icon-btn sm" onClick={onOptions} aria-label="Route options">
              <SlidersHorizontal size={22} />
            </button>
          )}
          <button className="icon-btn sm" onClick={onEnd} aria-label="End drive">
            <X size={22} />
          </button>
        </div>
      )}
      {notice && <p className="drive-notice">{notice}</p>}
      {!in3d && (
        <div className="maneuver">
          {/* Approaching says which block is next; only arriving says "You're here", so the two never blur. */}
          <span className="maneuver-verb">
            {here
              ? `You're here: check ${s.look === 'both' && curbs.filter((c) => c.state !== 'out' && c.state !== 'cant').length > 1 ? 'both sides' : `the ${curbs.find((c) => c.state === 'best')?.side ?? 'right'} side`}`
              : move.main.turn == null || (move.main.turn === 'straight' && !move.then)
                ? 'Next block'
                : verb(move.main.turn)}
          </span>
          <span className="maneuver-street">{move.main.street}</span>
          {move.then && (
            <span className="maneuver-sub">
              Then {move.then.turn === 'straight' ? 'straight' : move.then.turn} onto {move.then.street}
            </span>
          )}
        </div>
      )}
      {(!in3d || open) && sides}
      {here && !in3d && callouts}
      {open && (
        <div className="drive-details">
          <p className="drive-meta">
            {in3d && <b>{face.name}</b>}
            {block && <span>{block}</span>}
            <span>
              <Footprints size={14} /> <b>{fmtWalk(s.walkMinutes)}</b>
            </span>
          </p>
          {(!here || in3d) && callouts}
          {note && <Callout tone="info" icon={TrendingDown} title={note} />}
          {in3d && last && onMore && (
            <button disabled={extending} onClick={onMore}>
              {extending ? 'Extending…' : 'Extend route'}
            </button>
          )}
        </div>
      )}
      <div className="drive-buttons">
        <button className="primary" onClick={() => onPark(face.id)}>
          Parked here
        </button>
        {/* Driving past a block moves on by itself; at the end, plan more. In 3D the row stays one line: it's in Details. */}
        {last && onMore && !in3d && (
          <button disabled={extending} onClick={onMore}>
            {extending ? 'Extending…' : 'Extend route'}
          </button>
        )}
        {in3d && view && (
          <button className="details-btn" onClick={() => view.onChange('map')} aria-label="Switch to map">
            <MapIcon size={20} />
          </button>
        )}
        <button
          className="details-btn"
          onClick={() => setOpen(!opened)}
          aria-expanded={opened}
          aria-label={opened ? 'Hide details' : 'Show details'}
        >
          {opened ? <ChevronDown size={22} /> : <ChevronUp size={22} />}
        </button>
      </div>
      {view && !in3d && (
        <button className="view-btn" onClick={() => view.onChange('3d')}>
          <Box size={18} />
          Switch to 3D
        </button>
      )}
    </div>
  )
}

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

function verb(turn: Turn | null): string {
  if (!turn) return 'Start on'
  if (turn === 'straight') return 'Keep going on'
  if (turn === 'uturn') return 'U-turn onto'
  return `Turn ${turn} onto`
}

/** The next turn to make, and the one after it if there is one before the block to check. */
function maneuvers(
  s: DriveStep,
  progressM: number | null,
): {
  main: { street: string; turn: Turn | null }
  then?: { street: string; turn: Turn }
  /** On the block to check. */
  arrived: boolean
} {
  let items = s.via.map((street, i) => ({ street, turn: s.turns?.[i] ?? null, m: s.viaM?.[i] ?? 0 }))
  // Turns already made drop off as GPS shows you past them (a few meters early, to read ahead of the corner).
  if (progressM != null && s.viaM?.length) {
    if (progressM >= s.blockM - 5) return { main: items.at(-1)!, arrived: true }
    const passed = items.filter((x) => x.m <= progressM + 5).length
    // On the right street but blocks away from the one to check.
    if (passed >= items.length) return { main: { ...items.at(-1)!, turn: 'straight' }, arrived: false }
    if (passed > 0) items = items.slice(passed)
  }
  // Carrying on along the street you're already on isn't an instruction, unless it's the whole leg.
  if (items.length > 1 && items[0].turn === 'straight') items.shift()
  const [main, then] = items
  if (!main) return { main: { street: '', turn: null }, arrived: false }
  // "then …" only for the last turn, onto the block to check; any turn in between is said when it's next.
  const last = items.length === 2 && then?.turn ? { street: then.street, turn: then.turn } : undefined
  return { main, then: last, arrived: false }
}

/** "between 6th Avenue and 7th Avenue", or "by Carlton Avenue" when one end has no cross street. */
function blockLabel(f: { from: string; to: string }): string {
  if (f.from && f.to) return `between ${f.from} and ${f.to}`
  return f.from || f.to ? `by ${f.from || f.to}` : ''
}

/** "9+ spots", "8s", …, "under 6". */
function bandLabel(b: number): string {
  return b >= 9 ? '9 and up' : b <= 5 ? 'Under 6' : `${b}s`
}

/**
 * A plain note when this block beats the rest of the drive: "Best block left on your route. The rest are only
 * good until Tue." Said in terms of time, not scores.
 */
function milestone(steps: DriveStep[], at: number): string | null {
  const here = steps[at]
  const rest = steps.slice(at + 1)
  if (!rest.length || !here.nextTicket) return null
  const restBest = rest.reduce((b, x) => (x.runwayHours > b.runwayHours ? x : b))
  // Only worth saying when the drop is real: at least a day.
  if (here.runwayHours - restBest.runwayHours < 24) return null
  const till = restBest.nextTicket ? fmtWhenShort(restBest.nextTicket) : null
  return till
    ? `Best block left on your route. The rest are only good until ${till}.`
    : 'Best block left on your route.'
}

/** What one curb box says: a score to look for, a reason it's not worth it, or why there's nothing to look at. */
function curbText(c: Curb): { main: string; hint: string } {
  if (c.state === 'best' || c.state === 'look' || c.state === 'worse') {
    const hint = c.state === 'best' ? 'Look here' : c.state === 'look' ? 'Also good' : 'Backup'
    return { main: c.until === undefined ? hint : `Until ${fmtWhenShort(c.until)}`, hint }
  }
  if (c.state === 'cant') {
    if (c.why === 'oncoming') return { main: 'Oncoming', hint: 'Two-way street' }
    if (c.why === 'rightOnly') return { main: 'Right side only', hint: 'Left not checked here' }
    return { main: 'No parking', hint: 'Nothing to park on' }
  }
  if (c.state !== 'out') return { main: '', hint: '' }
  const w = c.why
  if (w.why === 'noParking' && w.rule === 'noData') return { main: REASON_LABEL.noData, hint: 'Check the signs' }
  if (w.why === 'noParking' && w.rule === 'notParking')
    return { main: REASON_LABEL.notParking, hint: 'No signs on file' }
  if (w.why === 'noParking') return { main: REASON_LABEL[w.rule] ?? 'No parking', hint: 'Not allowed' }
  if (w.why === 'tooShort') return { main: 'Too short', hint: 'For your car' }
  if (w.why === 'far') return { main: 'Too far', hint: 'To walk home' }
  if (w.why === 'painted') return { main: 'Never', hint: 'You ruled it out' }
  if (w.why === 'until') return { main: w.at ? `Until ${fmtWhen(w.at)}` : 'Short stay', hint: 'Not long enough' }
  return { main: 'Checked', hint: 'Already passed' }
}

function CurbBox({ curb: c }: { curb: Curb }) {
  const { main, hint } = curbText(c)
  const scored = c.state === 'best' || c.state === 'look' || c.state === 'worse'
  const color = scored ? SCORE_COLOR[band(c.score)] : undefined
  return (
    <div
      className={`side-box ${c.state}`}
      style={c.state === 'best' || c.state === 'look' ? { borderColor: color } : undefined}
    >
      <span className="side-label" aria-label={c.side === 'left' ? 'Left side' : 'Right side'}>
        {c.side === 'left' ? '←' : '→'}
      </span>
      <span className={scored ? 'side-score' : 'side-why'} style={scored ? { color } : undefined} title={hint}>
        {main}
      </span>
    </div>
  )
}

/** Routes saved before curbs were recorded: scored sides only. */
function legacyCurbs(s: DriveStep): Curb[] {
  return (['left', 'right'] as const).map((side): Curb => {
    const x = s.sides.find((y) => y.side === side)
    return x
      ? { side, faceId: x.faceId, state: x.score >= s.score ? 'best' : 'worse', score: x.score }
      : { side, faceId: null, state: 'out', why: { why: 'checked' } }
  })
}
