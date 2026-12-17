import type { DriveStep } from '../engine/steps.ts'
import type { BlockFace } from '../engine/types.ts'
import { band, fmtScore } from '../engine/grade.ts'
import { SCORE_COLOR } from './colors.ts'
import { fmtRule, fmtRunway, fmtStretchEnd, fmtTime, fmtWalk, fmtWhen } from './format.ts'

type Props = {
  steps: DriveStep[]
  at: number
  byId: Map<string, BlockFace>
  showList: boolean
  onStep: (i: number) => void
  onShowList: (v: boolean) => void
  onPark: (faceId: string) => void
  onEnd: () => void
}

/** The drive, one block at a time: where to go next, which curb to look at, and what to do if it's full. */
export function DriveGuide({ steps, at, byId, showList, onStep, onShowList, onPark, onEnd }: Props) {
  if (!steps.length)
    return (
      <>
        <h2>No legal spots found</h2>
        <p className="hint">Try “Also search farther blocks”, or a shorter stay.</p>
        <button onClick={onEnd}>Back</button>
      </>
    )

  if (showList)
    return (
      <>
        <div className="row-between">
          <h2>All stops, in driving order</h2>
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
  const last = at === steps.length - 1
  return (
    <>
      <div className="row-between">
        <span className="step-count">
          Stop {s.n} of {steps.length}
        </span>
        <button className="ghost small" onClick={onEnd}>
          End drive
        </button>
      </div>
      <p className="hint">{howToGetThere(s, at > 0 ? steps[at - 1].via.at(-1) : undefined, face.name)}</p>
      <div className="step-title">
        <h2 className="step-street">{face.name}</h2>
        <span className="grade big" style={{ background: SCORE_COLOR[band(s.score)] }}>
          {fmtScore(s.score)}
        </span>
      </div>
      <p className="step-block">{blockLabel(face)}</p>
      <p className="look">
        {s.sides.length > 1
          ? `👀 Look on both sides: ${s.sides.map((x) => `${x.side} ${fmtScore(x.score)}`).join(', ')}`
          : `${s.sides[0].side === 'right' ? '👉' : '👈'} Look on your ${s.sides[0].side}`}
      </p>
      <p>
        {s.nextTicket ? (
          <>
            If there's a spot, it's good until <b>{fmtWhen(s.nextTicket)}</b>
          </>
        ) : (
          <>
            If there's a spot, it's good for <b>45+ days</b>
          </>
        )}
        <span className="hint">
          {' '}
          ({fmtRunway(s.runwayHours)}) · {fmtWalk(s.walkMinutes)} home
        </span>
      </p>
      {stretch && (
        <p className="warn">
          Park {fmtStretchEnd(stretch, face)}: part of this curb has {stretch.avoided.map(fmtRule).join('; ')}.
        </p>
      )}
      {swept && <p className="badge swept">Just swept: stay in the car until {fmtTime(swept)}</p>}
      {milestone(steps, at) && <p className="milestone">{milestone(steps, at)}</p>}
      <div className="row">
        <button disabled={last} onClick={() => onStep(at + 1)}>
          {last ? 'Last stop' : 'Full, next block'}
        </button>
        <button className="primary" onClick={() => onPark(face.id)}>
          I parked here
        </button>
      </div>
      <div className="row-between">
        <button className="ghost small" disabled={at === 0} onClick={() => onStep(at - 1)}>
          ← Previous
        </button>
        <button className="ghost small" onClick={() => onShowList(true)}>
          All stops
        </button>
      </div>
    </>
  )
}

/** "Take 7th Avenue → Union Street, then turn onto", "Turn onto", "Keep going on" or "Start on". */
function howToGetThere(s: DriveStep, prevStreet: string | undefined, street: string): string {
  const before = s.via.slice(0, -1).filter((v) => v !== prevStreet || s.via[0] !== v)
  if (before.length) return `Take ${before.join(' → ')}, then turn onto`
  if (!prevStreet) return 'Start on'
  return prevStreet === street ? 'Keep going on' : 'Turn onto'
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

/** A note when the score band changes: "Next stop is a 7.4; 8s again at stop 7." */
function milestone(steps: DriveStep[], at: number): string | null {
  const here = band(steps[at].score)
  const prev = at > 0 ? band(steps[at - 1].score) : null
  const next = steps[at + 1] ? band(steps[at + 1].score) : null
  if (next !== null && next < here) {
    const back = steps.findIndex((x, i) => i > at + 1 && band(x.score) >= here)
    const nextScore = fmtScore(steps[at + 1].score)
    return back > 0
      ? `Next stop is a ${nextScore}. ${bandLabel(here)} again at stop ${back + 1}.`
      : `After this block, spots drop to ${bandLabel(next).toLowerCase()}.`
  }
  if (prev !== null && prev > here)
    return `The ${bandLabel(prev).toLowerCase()} are behind you; these are ${bandLabel(here).toLowerCase()}.`
  return null
}
