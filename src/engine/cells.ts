import type { LngLat } from './geo.ts'
import type { Dataset } from './types.ts'
import type { BlockPaint, PaintedBlocks } from './zones.ts'

/**
 * Big squares laid over the neighborhood, turned to line up with the street grid, for painting whole areas at once
 * ("never 4th Avenue", "always the park side") instead of block by block. Each street segment belongs to the square
 * its middle falls in.
 */
export type Grid = { origin: LngLat; angleDeg: number; sizeM: number }
/** Painted squares by key "i,j". */
export type PaintedCells = Record<string, BlockPaint>

/** About two short blocks along an avenue, most of an avenue block across. */
export const CELL_M = 200
const M_PER_DEG_LAT = 110_540
const mPerDegLng = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180)

/** The grid for a dataset: turned to the avenues' bearing, anchored at the dataset's southwest corner. */
/**
 * Marked squares are switched off for now: they made far blocks score and search as if close. While off, routes and
 * zones use walk time alone, Settings hides the tool, and any saved marks are kept but ignored.
 */
export const MARK_AREAS = false

export function gridFor(ds: Dataset): Grid {
  const bearings: number[] = []
  for (const s of ds.segments) {
    if (!s) continue
    if (!/Avenue|Park West/.test(s.name) || /Flatbush/.test(s.name)) continue
    const a = ds.nodes[s.nodes[0]]
    const b = ds.nodes[s.nodes[s.nodes.length - 1]]
    const dx = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180)
    const deg = (Math.atan2(dx, b[1] - a[1]) * 180) / Math.PI
    bearings.push(((deg % 90) + 90) % 90)
  }
  bearings.sort((x, y) => x - y)
  const angleDeg = bearings.length ? bearings[bearings.length >> 1] : 0
  let minLng = Infinity
  let minLat = Infinity
  for (const p of ds.nodes) {
    if (!p) continue
    const [x, y] = p
    minLng = Math.min(minLng, x)
    minLat = Math.min(minLat, y)
  }
  return { origin: [minLng, minLat], angleDeg, sizeM: CELL_M }
}

/** Meters east and north of the grid origin, turned into the grid's own axes. */
function toGrid(g: Grid, p: LngLat): [number, number] {
  const e = (p[0] - g.origin[0]) * mPerDegLng(g.origin[1])
  const n = (p[1] - g.origin[1]) * M_PER_DEG_LAT
  const a = (g.angleDeg * Math.PI) / 180
  // u runs along the avenues, v across them.
  return [e * Math.sin(a) + n * Math.cos(a), e * Math.cos(a) - n * Math.sin(a)]
}
function fromGrid(g: Grid, u: number, v: number): LngLat {
  const a = (g.angleDeg * Math.PI) / 180
  const e = u * Math.sin(a) + v * Math.cos(a)
  const n = u * Math.cos(a) - v * Math.sin(a)
  return [g.origin[0] + e / mPerDegLng(g.origin[1]), g.origin[1] + n / M_PER_DEG_LAT]
}

export function cellOf(g: Grid, p: LngLat): string {
  const [u, v] = toGrid(g, p)
  return `${Math.floor(u / g.sizeM)},${Math.floor(v / g.sizeM)}`
}

/** A square's four corners, closed, for drawing. */
export function cellRing(g: Grid, key: string): LngLat[] {
  const [i, j] = key.split(',').map(Number)
  const s = g.sizeM
  const c = [
    fromGrid(g, i * s, j * s),
    fromGrid(g, (i + 1) * s, j * s),
    fromGrid(g, (i + 1) * s, (j + 1) * s),
    fromGrid(g, i * s, (j + 1) * s),
  ]
  return [...c, c[0]]
}

const mid = (ds: Dataset, seg: number): LngLat => {
  const n = ds.segments[seg].nodes
  const a = ds.nodes[n[0]]
  const b = ds.nodes[n[n.length - 1]]
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}

/** Which square each street segment falls in, and the squares that hold any curb. */
export function cellIndex(ds: Dataset, g: Grid): { segCell: string[]; cells: Set<string> } {
  const segCell = ds.segments.map((_, i) => cellOf(g, mid(ds, i)))
  // Only squares with a curb to park on are worth showing.
  return { segCell, cells: new Set(ds.blockFaces.map((f) => segCell[f.segment])) }
}

/** Painted squares to painted street segments, for the router. */
export function paintFromCells(ds: Dataset, cells: PaintedCells, g = gridFor(ds)): PaintedBlocks {
  const out: PaintedBlocks = {}
  cellIndex(ds, g).segCell.forEach((k, i) => {
    if (cells[k]) out[i] = cells[k]
  })
  return out
}

/**
 * A starting point before you paint anything: the squares along the busy truck avenues are out, and the squares along
 * Prospect Park West (park on one side, low turnover) are always fine. Yours to tap away.
 */
const SUGGESTED: Record<string, BlockPaint> = {
  '4th Avenue': 'never',
  'Flatbush Avenue': 'never',
  'Prospect Park West': 'always',
}
export function suggestedCells(ds: Dataset, g = gridFor(ds)): PaintedCells {
  const out: PaintedCells = {}
  ds.segments.forEach((s, i) => {
    const p = SUGGESTED[s.name]
    if (p) out[cellOf(g, mid(ds, i))] ??= p
  })
  return out
}

/** Your painted squares, or the suggested ones if you've never painted. */
export const resolveCells = (ds: Dataset, cells: PaintedCells | null | undefined): PaintedCells =>
  cells ?? suggestedCells(ds)

/** Street segments painted, from your squares (null: the suggested ones). */
export const paintedBlocksFor = (ds: Dataset, cells: PaintedCells | null | undefined): PaintedBlocks =>
  paintFromCells(ds, resolveCells(ds, cells))
