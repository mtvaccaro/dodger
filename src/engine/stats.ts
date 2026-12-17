/** A completed park-and-move, as the stats need it. */
export type MoveLog = {
  faceId: string
  place: string
  parkedAt: Date
  leftAt: Date
  deadline: Date | null
  walkMinutes: number
  ticket: boolean
}

export type Stats = {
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
}

/** Cap each stay's weight so one month-long stay doesn't swamp the MVP ranking. */
const MVP_CAP_HOURS = 14 * 24

export function computeStats(history: MoveLog[], now = new Date()): Stats {
  const moves = [...history].sort((a, b) => a.leftAt.getTime() - b.leftAt.getTime())
  let streakMoves = 0
  let streakStart: Date | null = null
  for (let i = moves.length - 1; i >= 0 && !moves[i].ticket; i--) {
    streakMoves++
    streakStart = moves[i].parkedAt
  }
  const streakWeeks = streakStart ? Math.floor((now.getTime() - streakStart.getTime()) / (7 * 86400_000)) : 0

  const walks = moves.map((m) => m.walkMinutes).filter((w) => w > 0)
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

  return {
    streakMoves,
    streakWeeks,
    avgWalkMinutes: walks.length ? walks.reduce((a, b) => a + b, 0) / walks.length : null,
    longestRunwayHours: stays.length ? Math.max(...stays) : null,
    mvpBlocks,
    totalMoves: moves.length,
    tickets: moves.filter((m) => m.ticket).length,
  }
}
