import { fmtRunway } from './format.ts'
import { useStats } from './useStats.ts'

export function StreakChip({ onClick }: { onClick: () => void }) {
  const s = useStats()
  if (!s.totalMoves) return null
  return (
    <button className="chip" onClick={onClick}>
      🔥 {s.streakMoves}-move zero-ticket streak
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
          <div className="tiles">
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
