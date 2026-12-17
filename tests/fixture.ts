import type { BlockFace, Dataset, Rule, Segment } from '../src/engine/types.ts'

/**
 * A 3x3 grid of intersections, 100 m apart, in lng/lat around Park Slope.
 *
 *   6 — 7 — 8      rows are streets (y), columns are avenues (x)
 *   |   |   |
 *   3 — 4 — 5
 *   |   |   |
 *   0 — 1 — 2
 */
const LNG0 = -73.98
const LAT0 = 40.67
const DX = 100 / (111_320 * Math.cos((LAT0 * Math.PI) / 180))
const DY = 100 / 110_540

export function gridDataset(
  opts: { oneway?: Record<string, Segment['oneway']>; rules?: Record<string, Rule[]> } = {},
): Dataset {
  const nodes: [number, number][] = []
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) nodes.push([LNG0 + c * DX, LAT0 + r * DY])
  const pairs: [number, number, string][] = [
    [0, 1, 'A St'],
    [1, 2, 'A St'],
    [3, 4, 'B St'],
    [4, 5, 'B St'],
    [6, 7, 'C St'],
    [7, 8, 'C St'],
    [0, 3, '1 Ave'],
    [3, 6, '1 Ave'],
    [1, 4, '2 Ave'],
    [4, 7, '2 Ave'],
    [2, 5, '3 Ave'],
    [5, 8, '3 Ave'],
  ]
  const segments: Segment[] = pairs.map(([a, b, name], id) => ({
    id,
    name,
    nodes: [a, b],
    lengthM: 100,
    oneway: opts.oneway?.[`${a}-${b}`] ?? 0,
  }))
  const blockFaces: BlockFace[] = segments.flatMap((sg) =>
    (['L', 'R'] as const).map((side) => ({
      id: `${sg.id}${side}`,
      segment: sg.id,
      side,
      name: sg.name,
      from: '',
      to: '',
      curbM: 88,
      usableM: 88,
      hydrants: 0,
      density: 20,
      rules: opts.rules?.[`${sg.id}${side}`] ?? [],
      disqualified: null,
      signCount: 1,
    })),
  )
  return { version: 1, generatedAt: '', boundary: [], nodes, segments, blockFaces }
}

export const node = (ds: Dataset, i: number) => ds.nodes[i]
