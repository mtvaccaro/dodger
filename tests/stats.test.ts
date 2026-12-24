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
      avgWalkMinutes: null,
      longestRunwayHours: null,
      mvpBlocks: [],
    })
  })

  it('counts the spot the car is in now toward spot stats, not stays', () => {
    const s = computeStats([], day(3), { parkedAt: day(2), walkMinutes: 5, score: 88, searchMinutes: 7 })
    expect(s).toMatchObject({
      totalSpots: 1,
      totalMoves: 0,
      bestScore: 88,
      weekScore: 88,
      avgWalkMinutes: 5,
      fastestSearchMinutes: 7,
      longestRunwayHours: null,
    })
  })

  it('counts reported tickets', () => {
    const s = computeStats([move('1R', 1, 3), move('2L', 3, 5, true), move('1R', 5, 12)], day(22))
    expect(s.tickets).toBe(1)
    expect(s.totalMoves).toBe(3)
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

  it('averages this week’s spot scores and keeps the best', () => {
    const scoredMove = (from: number, to: number, score: number) => ({ ...move('1R', from, to), score })
    const cold = computeStats(
      [scoredMove(1, 2, 95), scoredMove(2, 3, 65), scoredMove(3, 4, 62), scoredMove(4, 5, 68)],
      day(6),
    )
    expect(cold.bestScore).toBe(95)
    expect(cold.weekScore).toBeCloseTo((95 + 65 + 62 + 68) / 4)
    const hot = computeStats(
      [scoredMove(1, 2, 70), scoredMove(2, 3, 91), scoredMove(3, 4, 93), scoredMove(4, 5, 100)],
      day(20),
    )
    expect(hot.weekScore).toBeNull()
  })
})

describe('search time', () => {
  it('averages and keeps the fastest of timed drives only', () => {
    const base = { faceId: 'a', place: 'A', deadline: null, walkMinutes: 3, ticket: false }
    const m = (d: number, searchMinutes?: number) => ({
      ...base,
      parkedAt: new Date(2026, 0, d),
      leftAt: new Date(2026, 0, d + 1),
      searchMinutes,
    })
    const s = computeStats([m(1, 12), m(3), m(5, 6)])
    expect(s.avgSearchMinutes).toBe(9)
    expect(s.fastestSearchMinutes).toBe(6)
    expect(computeStats([m(1)]).fastestSearchMinutes).toBeNull()
  })
})
