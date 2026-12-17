import { Flame, Snowflake } from 'lucide-react'
import { band, fmtScore } from '../engine/grade.ts'
import { SCORE_COLOR } from './colors.ts'
import { fmtRunway } from './format.ts'
import { useStats } from './useStats.ts'

export function StreakChip({ onClick }: { onClick: () => void }) {
  const s = useStats()
  if (!s.totalMoves) return null
  return (
    <button className="chip" onClick={onClick}>
      {s.run?.kind === 'cold' ? <Snowflake size={16} /> : <Flame size={16} />}
      {s.run ? runText(s.run) : `${s.streakMoves}-move zero-ticket streak`}
    </button>
  )
}

export function StatsSheet({ onClose }: { onClose: () => void }) {
  const s = useStats()
  return (
    <>
      <div className="row-between">
        <h2>Your parking record</h2>
        <button className="ghost small" onClick={onClose}>
          Done
        </button>
      </div>
      {!s.totalMoves ? (
        <p className="hint">Stats start after your first move. Tap “I moved the car” when you leave a spot.</p>
      ) : (
        <>
          {s.run && <p className="milestone">{runText(s.run)}</p>}
          {s.recentScores.length > 0 && (
            <div className="score-row" aria-label="Recent spot scores, oldest first">
              {s.recentScores.map((x, i) => (
                <span key={i} className="grade" style={{ background: SCORE_COLOR[band(x)] }}>
                  {fmtScore(x)}
                </span>
              ))}
            </div>
          )}
          <div className="tiles">
            <Tile value={s.weekScore == null ? '—' : fmtScore(s.weekScore)} label="average spot this week" />
            <Tile value={s.bestScore == null ? '—' : fmtScore(s.bestScore)} label="best spot" />
            <Tile
              value={`${s.streakMoves}`}
              label={`zero-ticket moves${s.streakWeeks ? ` · ${s.streakWeeks} wk` : ''}`}
            />
            <Tile
              value={s.avgWalkMinutes == null ? '—' : `${s.avgWalkMinutes.toFixed(1)} min`}
              label="average walk home"
            />
            <Tile
              value={s.longestRunwayHours == null ? '—' : fmtRunway(s.longestRunwayHours)}
              label="longest clean stay"
            />
            <Tile value={s.fastestSearchMinutes == null ? '—' : `${s.fastestSearchMinutes} min`} label="fastest find" />
            <Tile
              value={s.avgSearchMinutes == null ? '—' : `${Math.round(s.avgSearchMinutes)} min`}
              label="average time to park"
            />
            <Tile value={`${s.tickets}`} label={`tickets in ${s.totalMoves} move${s.totalMoves === 1 ? '' : 's'}`} />
          </div>
          {s.mvpBlocks.length > 0 && (
            <>
              <h3>MVP blocks</h3>
              <ol className="mvp">
                {s.mvpBlocks.map((b) => (
                  <li key={b.faceId}>
                    <span>{b.place}</span>
                    <small>
                      {b.times}× · {fmtRunway(b.score)} total
                    </small>
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </>
  )
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="tile">
      <b>{value}</b>
      <small>{label}</small>
    </div>
  )
}

function runText(r: { kind: 'hot' | 'cold'; count: number }): string {
  return r.kind === 'hot' ? `${r.count} spots of 9+ in a row` : `${r.count} spots under 7 in a row`
}
