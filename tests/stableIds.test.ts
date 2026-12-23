import { describe, expect, it } from 'vitest'
import { assignIds, indexPrevious, renumber } from '../scripts/build-data/stableIds.ts'
import type { LngLat } from '../src/engine/geo.ts'
import { withHoles } from '../src/engine/tiles.ts'
import type { Dataset, Scene, Segment } from '../src/engine/types.ts'

const nodes: LngLat[] = [
  [-73.98, 40.67],
  [-73.979, 40.671],
  [-73.978, 40.672],
  [-73.977, 40.673],
]
const seg = (id: number, a: number, b: number, name: string, oneway: Segment['oneway'] = 0): Segment => ({
  id,
  name,
  nodes: [a, b],
  lengthM: 100,
  oneway,
})
const prev: Dataset = {
  version: 1,
  generatedAt: '',
  boundary: [],
  nodes,
  segments: [seg(0, 0, 1, 'Union Street'), seg(1, 1, 2, 'Union Street', 1), seg(2, 2, 3, 'Union Street')],
  blockFaces: [],
}

describe('stable segment numbers', () => {
  it('keeps numbers by end points, turns two-way streets back, numbers new ones past the old highest', () => {
    const next: (Segment & { tags?: Record<string, string> })[] = [
      // Was 2, now listed first and drawn the other way round.
      { ...seg(0, 3, 2, 'Union Street'), tags: { 'parking:left': 'no' } },
      seg(1, 0, 1, 'Union Street'),
      // New street.
      seg(2, 1, 3, 'Garfield Place'),
    ]
    const r = assignIds(next, nodes, indexPrevious(prev))
    expect(r.ids).toEqual([2, 0, 3])
    expect(next[0].nodes).toEqual([2, 3])
    expect(next[0].tags).toEqual({ 'parking:right': 'no' })
    expect(r).toMatchObject({ kept: 2, turned: 1, added: 1, dropped: 1 })
  })

  it('gives a one-way that now runs the other way a new number, so its sides never swap', () => {
    const next = [seg(0, 2, 1, 'Union Street', 1), seg(1, 0, 1, 'Union Street', 1)]
    const r = assignIds(next, nodes, indexPrevious(prev))
    // Was 1 (from node 1 to 2), now from 2 to 1: new. Was two-way 0, now one-way the same way round: kept.
    expect(r.ids).toEqual([3, 0])
    expect(next[0].nodes).toEqual([2, 1])
  })

  it('keeps the number of a block whose ends moved a little, never a neighbor\'s', () => {
    // Union Street's middle block (1 to 2, about 140 m) after an edit moved its far corner 11 m along the street.
    const moved: LngLat[] = [...nodes, [-73.97792, 40.67207]]
    const next = [seg(0, 1, 4, 'Union Street', 1), seg(1, 4, 3, 'Union Street')]
    const r = assignIds(next, moved, indexPrevious(prev))
    // The moved block keeps 1; the next one keeps 2 by its own ends, though one of them moved too.
    expect(r.ids).toEqual([1, 2])
    expect(r.near).toBe(2)
    // A different street with the same ends doesn't match.
    const other = assignIds([seg(0, 1, 4, 'Garfield Place', 1)], moved, indexPrevious(prev))
    expect(other.ids).toEqual([3])
  })

  it('renumbers faces and scene rows, and leaves gaps that survive JSON', () => {
    const ds: Dataset = {
      ...prev,
      segments: [seg(0, 0, 1, 'A'), seg(1, 1, 2, 'B')],
      blockFaces: [
        { id: '1R', segment: 1, side: 'R' } as Dataset['blockFaces'][number],
        { id: '0L', segment: 0, side: 'L' } as Dataset['blockFaces'][number],
      ],
    }
    const scene = { lots: [[1, 0, 0, 0, 0, 0, 0, 0]], trees: [], hydrants: [[0, 1, 5]], zones: [] } as unknown as Scene
    renumber(ds, scene, [5, 2])
    expect(ds.segments[5].name).toBe('A')
    expect(ds.segments[2].name).toBe('B')
    expect(ds.blockFaces.map((f) => f.id)).toEqual(['2R', '5L'])
    expect(scene.lots[0][0]).toBe(2)
    expect(scene.hydrants[0][0]).toBe(5)
    const back = withHoles(JSON.parse(JSON.stringify(ds)) as Dataset)
    expect(back.segments.filter(Boolean).map((s) => s.id)).toEqual([2, 5])
    expect(0 in back.segments).toBe(false)
  })
})
