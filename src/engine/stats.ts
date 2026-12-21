/** A completed park-and-move, as the stats need it. */
export type MoveLog = {
  faceId: string
  place: string
  parkedAt: Date
  leftAt: Date
  deadline: Date | null
  walkMinutes: number
  ticket: boolean
  /** Spot score out of 100; absent on moves saved before scores existed. */
  score?: number
  /** Minutes from starting the drive to parking; absent when parked without one. */
  searchMinutes?: number
}

/** Three or more spots in a row at 9+ ("hot") or under 7 ("cold"), counting back from the latest. */
export type ScoreRun = { kind: 'hot' | 'cold'; count: number }

/** The spot the car is in now: counts toward spot stats (score, walk, time to park) but not stays or streaks. */
export type CurrentPark = Pick<MoveLog, 'parkedAt' | 'walkMinutes' | 'score' | 'searchMinutes'>

export type Stats = {
  /** Spots counted, the current one included. */
  totalSpots: number
  /** Moves in a row, most recent first, without a ticket. */
  streakMoves: number
  /** Whole weeks since the streak began (first ticket-free move after the last ticket). */
  streakWeeks: number
  avgWalkMinutes: number | null
  /** Longest stay that ended without a ticket, in hours. */
  longestRunwayHours: number | null
  mvpBlocks: { faceId: string; place: string; times: number; score: number }[]
  totalMoves: number
  tickets: number
  /** Average spot score over moves that ended in the last 7 days. */
  weekScore: number | null
  bestScore: number | null
  run: ScoreRun | null
  /** Latest scores, oldest first, for a sparkline-style row. */
  recentScores: number[]
  /** Time from starting a drive to parking, over drives that were timed. */
  avgSearchMinutes: number | null
  fastestSearchMinutes: number | null
}

/** Cap each stay's weight so one month-long stay doesn't swamp the MVP ranking. */
const MVP_CAP_HOURS = 14 * 24

export function computeStats(history: MoveLog[], now = new Date(), current?: CurrentPark | null): Stats {
  const moves = [...history].sort((a, b) => a.leftAt.getTime() - b.leftAt.getTime())
  let streakMoves = 0
  let streakStart: Date | null = null
  for (let i = moves.length - 1; i >= 0 && !moves[i].ticket; i--) {
    streakMoves++
    streakStart = moves[i].parkedAt
  }
  const streakWeeks = streakStart ? Math.floor((now.getTime() - streakStart.getTime()) / (7 * 86400_000)) : 0

  const spots: (CurrentPark & { leftAt?: Date })[] = current ? [...moves, current] : moves
  const walks = spots.map((m) => m.walkMinutes).filter((w) => w > 0)
  const searches = spots.flatMap((m) => (m.searchMinutes != null ? [m.searchMinutes] : []))
  const clean = moves.filter((m) => !m.ticket)
  const stays = clean.map((m) => (m.leftAt.getTime() - m.parkedAt.getTime()) / 3600_000)

  const byFace = new Map<string, { faceId: string; place: string; times: number; score: number }>()
  for (const m of clean) {
    const e = byFace.get(m.faceId) ?? { faceId: m.faceId, place: m.place, times: 0, score: 0 }
    e.times++
    e.score += Math.min(MVP_CAP_HOURS, (m.leftAt.getTime() - m.parkedAt.getTime()) / 3600_000)
    byFace.set(m.faceId, e)
  }
  const mvpBlocks = [...byFace.values()].sort((a, b) => b.score - a.score || b.times - a.times).slice(0, 3)

  const scored = spots.filter((m) => m.score != null)
  // A spot counts toward this week when it was left in the last 7 days, or is still the car's spot.
  const week = scored.filter((m) => !m.leftAt || now.getTime() - m.leftAt.getTime() <= 7 * 86400_000)
  let run: ScoreRun | null = null
  const latest = scored.at(-1)?.score
  if (latest != null && (latest >= 90 || latest < 70)) {
    const kind = latest >= 90 ? 'hot' : 'cold'
    let count = 0
    for (let i = scored.length - 1; i >= 0; i--) {
      const s = scored[i].score!
      if (kind === 'hot' ? s >= 90 : s < 70) count++
      else break
    }
    if (count >= 3) run = { kind, count }
  }

  return {
    weekScore: week.length ? week.reduce((a, m) => a + m.score!, 0) / week.length : null,
    bestScore: scored.length ? Math.max(...scored.map((m) => m.score!)) : null,
    run,
    recentScores: scored.slice(-10).map((m) => m.score!),
    streakMoves,
    streakWeeks,
    avgWalkMinutes: walks.length ? walks.reduce((a, b) => a + b, 0) / walks.length : null,
    longestRunwayHours: stays.length ? Math.max(...stays) : null,
    mvpBlocks,
    totalMoves: moves.length,
    totalSpots: spots.length,
    tickets: moves.filter((m) => m.ticket).length,
    avgSearchMinutes: searches.length ? searches.reduce((a, b) => a + b, 0) / searches.length : null,
    fastestSearchMinutes: searches.length ? Math.min(...searches) : null,
  }
}
