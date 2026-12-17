import { describe, expect, it } from 'vitest'
import { computeStats, type MoveLog } from '../src/engine/stats.ts'

const day = (d: number) => new Date(Date.UTC(2027, 0, d, 15))
const move = (faceId: string, from: number, to: number, ticket = false, walk = 4): MoveLog => ({
  faceId,
  place: `Block ${faceId}`,
  parkedAt: day(from),
  leftAt: day(to),
  deadline: day(to),
  walkMinutes: walk,
  ticket,
})

describe('computeStats', () => {
  it('handles an empty history', () => {
    const s = computeStats([])
    expect(s).toMatchObject({
      streakMoves: 0,
      streakWeeks: 0,
      avgWalkMinutes: null,
      longestRunwayHours: null,
      mvpBlocks: [],
    })
  })

  it('counts the zero-ticket streak since the last ticket', () => {
    const s = computeStats(
      [move('1R', 1, 3), move('2L', 3, 5, true), move('1R', 5, 12), move('3L', 12, 15), move('1R', 15, 20)],
      day(22),
    )
    expect(s.streakMoves).toBe(3)
    expect(s.streakWeeks).toBe(2) // streak began Jan 5, now Jan 22
    expect(s.tickets).toBe(1)
  })

  it('reports average walk, longest clean stay, and MVP blocks', () => {
    const s = computeStats([
      move('1R', 1, 8, false, 2),
      move('2L', 8, 9, false, 6),
      move('1R', 9, 16, false, 4),
      move('3L', 16, 30, true, 8),
    ])
    expect(s.avgWalkMinutes).toBe(5)
    expect(s.longestRunwayHours).toBe(7 * 24)
    expect(s.mvpBlocks.map((b) => b.faceId)).toEqual(['1R', '2L'])
    expect(s.mvpBlocks[0].times).toBe(2)
  })
})
