import { Button } from './Button.tsx'
import { ScoreBadge } from './ScoreBadge.tsx'
import { ScreenHeader } from './ScreenHeader.tsx'
import { Callout } from './Callout.tsx'
import { useNow } from './useNow.ts'
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Box,
  Camera,
  CircleDollarSign,
  Crosshair,
  Flag,
  Footprints,
  Map as MapIcon,
  MapPinned,
  Route as RouteIcon,
  Sparkles,
  SlidersHorizontal,
  TrendingDown,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { setVoiceOn, unlockVoice, useVoiceOn, voiceSupported } from './voice.ts'
import { track } from './analytics.ts'
import { aimSide, curbHours, type Curb, type DriveStep } from '../engine/steps.ts'
import type { BlockFace } from '../engine/types.ts'
import { band } from '../engine/grade.ts'
import { SCORE_COLOR } from './colors.ts'
import type { DriveViewKind } from './ViewSwitch.tsx'
import type { Turn } from '../engine/line.ts'
import {
  REASON_LABEL,
  blockSpan,
  fmtMeter,
  fmtRule,
  fmtStretchEnd,
  fmtTime,
  fmtWalk,
  fmtWhen,
  fmtWhenShort,
} from './format.ts'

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
  /** One quiet line about the road ahead: a suspected camera (src/ui/cameras.ts). */
  headsUp?: string | null
  /** Plan the next stretch of the drive; absent for a preview. */
  onMore?: () => void
  extending?: boolean
  /** Reached the end of the route without parking: offer to plan more blocks, or end the drive. */
  ended?: boolean
  /** Map or 3D, and switching between them. */
  view?: { kind: DriveViewKind; onChange: (v: DriveViewKind) => void }
  /** When the route came back empty: plan again with farther blocks, or with any length of stay. Absent for a preview. */
  retry?: { farther: boolean; shorter: boolean; onRetry: (change: 'farther' | 'shorter') => void }
  /** On the map: show the whole route instead of the stretch ahead. */
  fullRoute?: { on: boolean; onToggle: () => void }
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
  headsUp,
  onMore,
  extending,
  ended,
  view,
  retry,
  fullRoute,
}: Props) {
  // Each side's stay counts down from now.
  const now = useNow()
  const voice = useVoiceOn()
  if (!steps.length)
    return (
      <>
        <h2>No legal spots on this route</h2>
        <p className="hint">Every block within your walk is too short, swept too soon or off limits.</p>
        {retry?.farther && (
          <Button variant="primary" size="lg" block onClick={() => retry.onRetry('farther')}>
            Search farther blocks
          </Button>
        )}
        {retry?.shorter && (
          <Button
            variant={retry.farther ? 'secondary' : 'primary'}
            size="lg"
            block
            onClick={() => retry.onRetry('shorter')}
          >
            Allow shorter stays
          </Button>
        )}
        {onOptions && (
          <Button variant="secondary" block onClick={onOptions}>
            Route options
          </Button>
        )}
        <Button variant="quiet" onClick={onEnd}>
          Back
        </Button>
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
          </div>
        </div>
        {notice && <p className="drive-notice">{notice}</p>}
        <div className="drive-end-buttons">
          <Button variant="primary" size="lg" block disabled={extending} onClick={onMore}>
            {extending ? 'Planning more blocks…' : 'Keep looking'}
          </Button>
          <Button variant="secondary" size="lg" block disabled={extending} onClick={onEnd}>
            End drive
          </Button>
        </div>
      </div>
    )

  if (showList)
    return (
      <>
        <ScreenHeader title="Every block, in driving order" onBack={() => onShowList(false)} />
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
                    {[blockSpan(f), fmtWalk(s.walkMinutes)].filter(Boolean).join(' · ')}
                    {s.stops.every((x) => x.meter) && ' · metered'}
                  </small>
                </span>
                <ScoreBadge score={s.score} size="lg" />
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
  // The street view's own top card says where to turn, so in 3D the drawer leaves the turn out; everything else is
  // the same in both views.
  const in3d = view?.kind === '3d'
  const block = blockLabel(face)
  // When both sides are legal but one stays legal a day longer, the drive points to it.
  const aim = aimSide(curbs, now)
  const look = aim
    ? `the ${aim} side`
    : s.look === 'both' && curbs.filter((c) => c.state !== 'out' && c.state !== 'cant').length > 1
      ? 'both sides'
      : `the ${curbs.find((c) => c.state === 'best')?.side ?? 'right'} side`
  // Approaching says which turn is next; only arriving says "You're here", so the two never blur.
  const instruction = here
    ? `You're here: ${aim ? 'aim for' : 'check'} ${look}`
    : move.main.street === face.name && (move.main.turn == null || move.main.turn === 'straight')
      ? null
      : `${move.main.turn == null || move.main.turn === 'straight' ? 'Keep going on' : verb(move.main.turn)} ${move.main.street}${
          move.then
            ? `, then ${move.then.turn === 'straight' ? 'straight' : move.then.turn} onto ${move.then.street}`
            : ''
        }`
  return (
    <div className={`driving${here ? ' here' : ''}`}>
      {notice && <p className="drive-notice">{notice}</p>}
      {!in3d && instruction && <p className="drive-turn">{instruction}</p>}
      {headsUp && (
        <p className="drive-heads-up" role="status">
          <Camera aria-hidden /> {headsUp}
        </p>
      )}
      <div className="drive-block">
        <ScoreBadge score={s.score} size="lg" />
        <div className="drive-block-text">
          <h2>{face.name}</h2>
          <p className="drive-meta">
            {/* The walk first: a long block name is the part that gets cut off. */}
            <span>
              <Footprints size={13} /> {fmtWalk(s.walkMinutes)}
            </span>
            {block && <span>{block}</span>}
          </p>
        </div>
        {onOptions && (
          <Button variant="icon" size="lg" onClick={onOptions} aria-label="Route options">
            <SlidersHorizontal size={24} />
          </Button>
        )}
        <Button variant="icon" size="lg" onClick={onEnd} aria-label="End drive">
          <X size={24} />
        </Button>
      </div>
      {/* Left card on the left, right on the right, as the street is. Big enough to read from a dash mount. */}
      <div className={here ? 'side-cards now' : 'side-cards'}>
        {curbs.map((c) => (
          <SideCard
            key={c.side}
            curb={c}
            aim={aim === c.side}
            now={now}
            noSweep={!!(c.faceId && byId.get(c.faceId)?.noSweep)}
          />
        ))}
      </div>
      {/* Notes about the block matter once you're on it; on the way they'd only push the map up. */}
      {here && (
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
          {note && <Callout tone="info" icon={TrendingDown} title={note} />}
        </>
      )}
      <div className="drive-buttons">
        <Button variant="primary" size="lg" onClick={() => onPark(face.id)}>
          Parked here
        </Button>
        {fullRoute && !in3d && (
          <Button
            variant="square"
            size="lg"
            onClick={fullRoute.onToggle}
            aria-pressed={fullRoute.on}
            aria-label="Full route"
          >
            <RouteIcon size={24} />
          </Button>
        )}
        {voiceSupported && (
          <Button
            variant="square"
            size="lg"
            onClick={() => {
              unlockVoice()
              setVoiceOn(!voice)
              track('voice_toggled', { on: !voice, view: view?.kind ?? null })
            }}
            aria-pressed={voice}
            aria-label="Voice guidance"
          >
            {voice ? <Volume2 size={24} /> : <VolumeX size={24} />}
          </Button>
        )}
        {view && (
          <Button
            variant="square"
            size="lg"
            onClick={() => view.onChange(in3d ? 'map' : '3d')}
            aria-label={in3d ? 'Switch to map' : 'Switch to 3D'}
          >
            {in3d ? <MapIcon size={24} /> : <Box size={24} />}
          </Button>
        )}
        {/* Driving past a block moves on by itself; at the end, plan more, on a row of its own so the row above keeps
            its 56 px buttons whole at phone width. */}
        {last && onMore && (
          <Button variant="secondary" size="lg" className="drive-extend" disabled={extending} onClick={onMore}>
            {extending ? 'Extending…' : 'Extend route'}
          </Button>
        )}
      </div>
    </div>
  )
}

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
  if (w.why === 'noParking' && w.rule === 'noData') return { main: REASON_LABEL.noData, hint: 'Check the sign' }
  if (w.why === 'noParking' && w.rule === 'notParking')
    return { main: REASON_LABEL.notParking, hint: 'No signs on file' }
  if (w.why === 'noParking') return { main: REASON_LABEL[w.rule] ?? 'No parking', hint: 'Not allowed' }
  if (w.why === 'tooShort') return { main: 'Too short', hint: 'For your car' }
  if (w.why === 'far') return { main: 'Too far', hint: 'To walk home' }
  if (w.why === 'painted') return { main: 'Never', hint: 'You ruled it out' }
  if (w.why === 'until') return { main: w.at ? `Until ${fmtWhen(w.at)}` : 'Short stay', hint: 'Not long enough' }
  return { main: 'Checked', hint: 'Already passed' }
}

/** How long a side stays legal, as a figure and a unit for a big display: ["2", "days"], ["19", "hrs"], ["45", "min"]. */
function stayParts(hours: number): [string, string] {
  if (!isFinite(hours)) return ['45+', 'days']
  if (hours < 1) return [String(Math.floor(hours * 60)), 'min']
  if (hours < 48) return [String(Math.floor(hours)), Math.floor(hours) === 1 ? 'hr' : 'hrs']
  return [String(Math.floor(hours / 24)), 'days']
}

const SPOKEN_UNIT: Record<string, string> = { hr: 'hour', hrs: 'hours', min: 'minutes' }

/**
 * One side of the block, placed where it is on the street: how long it stays legal and until when, or why there's
 * nothing to look for. Read at a glance from a dash mount, so it's big, high contrast, and never relies on color alone:
 * the arrow and its place say which side, an icon and words say the state.
 */
function SideCard({ curb: c, aim, now, noSweep }: { curb: Curb; aim: boolean; now: Date; noSweep: boolean }) {
  const side = c.side === 'left' ? 'Left' : 'Right'
  const Arrow = c.side === 'left' ? ArrowLeft : ArrowRight
  const hours = curbHours(c, now)
  const scored = c.state === 'best' || c.state === 'look' || c.state === 'worse'
  const until = 'until' in c ? c.until : null
  // No sweeping at all: no figure to show, since the city's 7-day limit still applies.
  const stay = hours != null && !(noSweep && !until) ? stayParts(hours) : null
  // A legal side: how long it's good for, big, and until when. Anything else: why there's nothing to look for.
  const { main, hint } = stay
    ? {
        main: '',
        hint: until ? `until ${fmtWhenShort(until, now).replace(/ (AM|PM)$/, '\u00a0$1')}` : 'no sweep for 45 days',
      }
    : scored
      ? {
          main: 'Legal',
          hint: noSweep
            ? 'no sweeping here'
            : c.state === 'best'
              ? 'Look here'
              : c.state === 'look'
                ? 'Also good'
                : 'Backup',
        }
      : curbText(c)
  const said = stay ? `good for ${stay[0]} ${SPOKEN_UNIT[stay[1]] ?? stay[1]}, ${hint}` : `${main}, ${hint}`
  return (
    <div
      className={`side-card side-card-${c.side}${aim ? ' side-card-aimed' : ''}`}
      data-state={c.state}
      style={scored && c.state !== 'worse' && !aim ? { borderColor: SCORE_COLOR[band(c.score)] } : undefined}
      role="group"
      aria-label={`${side} side: ${said}.${aim ? ' Aim here.' : ''}`}
    >
      <div className="side-card-head" aria-hidden>
        <Arrow className="side-card-arrow" strokeWidth={3} />
        {stay ? (
          <span className="side-card-stay">
            <b>{stay[0]}</b> {stay[1]}
          </span>
        ) : (
          <span className="side-card-why">
            {!scored && <Ban className="side-card-icon" strokeWidth={2.6} />}
            {main}
          </span>
        )}
      </div>
      <span className="side-card-until" aria-hidden>
        {hint}
      </span>
      {aim && (
        <span className="side-card-aim" aria-hidden>
          <Crosshair strokeWidth={2.6} /> Aim here
        </span>
      )}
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
