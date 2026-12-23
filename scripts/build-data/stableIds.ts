// Keeps segment numbers the same from one data build to the next. A block-face is `${segment}${side}`, and the app
// saves those (the parked car, its history, routes), so a rebuild that renumbered segments would move saved spots to
// other blocks. Each new segment is matched to the previous build's by its two end points and its name; failing that,
// to one of the same street whose ends moved a little (an OSM edit, a nudged node); a match keeps the old number and
// the old direction, so its left and right curbs stay the same. New segments get numbers past the
// previous build's highest. Numbers of segments that are gone are never reused: those slots stay empty (null in the
// whole-file JSON, absent from tiles).
import type { LngLat } from '../../src/engine/geo.ts'
import { nearestFace } from '../../src/engine/snap.ts'
import type { Dataset, Scene, Segment } from '../../src/engine/types.ts'

/** End points closer than about a meter count as the same point. */
const pointKey = (p: LngLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`

function endsKey(nodes: LngLat[], sg: Segment): { key: string; forward: boolean } {
  const a = pointKey(nodes[sg.nodes[0]])
  const b = pointKey(nodes[sg.nodes.at(-1)!])
  return a <= b ? { key: `${a}|${b}`, forward: true } : { key: `${b}|${a}`, forward: false }
}

/** A previous segment, for the near match: its ends and the point halfway along it, in meters. */
type Shape = { id: number; name: string; drivable: boolean; a: XY; b: XY; mid: XY; len: number }
type XY = [number, number]

/** The same flat meters the app uses at NYC's latitude. */
const xy = (p: LngLat): XY => [p[0] * 84_300, p[1] * 110_540]
const dist = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1])

function shapeOf(nodes: LngLat[], sg: Segment): Omit<Shape, 'id' | 'name' | 'drivable'> {
  const pts = sg.nodes.map((n) => xy(nodes[n]))
  let len = 0
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i])
  let left = len / 2
  let mid = pts[0]
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1], pts[i])
    if (l >= left && l > 0) {
      const t = left / l
      mid = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]
      break
    }
    left -= l
  }
  return { a: pts[0], b: pts.at(-1)!, mid, len }
}

/** Grid cell for the near match, by the point halfway along. */
const NEAR_CELL = 100
const cellOf = (p: XY) => `${Math.floor(p[0] / NEAR_CELL)},${Math.floor(p[1] / NEAR_CELL)}`
/** For the near match, each end may move this far... */
const NEAR_END_M = 25
/** ...and the middle no more than half the old block's length (so a short block can't take its neighbor's number). */
const nearMidM = (len: number) => Math.max(5, Math.min(NEAR_END_M, len / 2))

/** The previous build, if any: its segments by end points, and its nodes by position. */
export type PreviousIds = {
  byEnds: Map<string, { id: number; name: string; drivable: boolean; forward: boolean }[]>
  byCell: Map<string, Shape[]>
  next: number
  nodesAt: Map<string, number[]>
  nextNode: number
}

const nodeKey = (p: LngLat) => `${p[0]},${p[1]}`

export function indexPrevious(prev: Dataset): PreviousIds {
  const byEnds: PreviousIds['byEnds'] = new Map()
  const byCell: PreviousIds['byCell'] = new Map()
  let max = -1
  prev.segments.forEach((sg) => {
    if (!sg) return
    max = Math.max(max, sg.id)
    const { key, forward } = endsKey(prev.nodes, sg)
    const list = byEnds.get(key) ?? []
    list.push({ id: sg.id, name: sg.name, drivable: sg.oneway !== null, forward })
    byEnds.set(key, list)
    const shape: Shape = { id: sg.id, name: sg.name, drivable: sg.oneway !== null, ...shapeOf(prev.nodes, sg) }
    const cell = cellOf(shape.mid)
    const inCell = byCell.get(cell)
    if (inCell) inCell.push(shape)
    else byCell.set(cell, [shape])
  })
  const nodesAt: PreviousIds['nodesAt'] = new Map()
  let maxNode = -1
  prev.nodes.forEach((p, n) => {
    if (!p) return
    maxNode = Math.max(maxNode, n)
    const k = nodeKey(p)
    const list = nodesAt.get(k)
    if (list) list.push(n)
    else nodesAt.set(k, [n])
  })
  return { byEnds, byCell, next: max + 1, nodesAt, nextNode: maxNode + 1 }
}

/**
 * Node numbers carry over too, by position. Nothing on a phone names a node, but tiles list them, so stable node
 * numbers keep an unchanged tile's file unchanged and a rebuild's diff small. Run after `renumber`.
 */
export function renumberNodes(dataset: Dataset, prev: PreviousIds | null): void {
  if (!prev) return
  const taken = new Set<number>()
  const ids: number[] = new Array(dataset.nodes.length)
  dataset.nodes.forEach((p, i) => {
    const id = prev.nodesAt.get(nodeKey(p))?.find((n) => !taken.has(n))
    if (id === undefined) return
    taken.add(id)
    ids[i] = id
  })
  let next = prev.nextNode
  for (let i = 0; i < ids.length; i++) if (ids[i] === undefined) ids[i] = next++
  const nodes: LngLat[] = new Array(ids.reduce((m, id) => Math.max(m, id + 1), 0))
  dataset.nodes.forEach((p, i) => (nodes[ids[i]] = p))
  dataset.nodes = nodes
  dataset.segments.forEach((sg) => (sg.nodes = sg.nodes.map((n) => ids[n])))
}

/** Swap OSM's left and right tags, for a way turned around. */
function swapSides(tags: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(tags)) {
    out[k.replace(/:left\b|:right\b/g, (m) => (m === ':left' ? ':right' : ':left'))] = v
  }
  return out
}

/**
 * Pick each segment's number, before anything else is computed from the segments. Turns a two-way segment around when
 * the previous build ran it the other way, so `L` and `R` name the same curbs as before. Returns the number for each
 * index in `segments`. Without a previous build, numbers are the indexes.
 */
export function assignIds(
  segments: (Segment & { tags?: Record<string, string> })[],
  nodes: LngLat[],
  prev: PreviousIds | null,
): { ids: number[]; kept: number; near: number; turned: number; added: number; dropped: number } {
  if (!prev) return { ids: segments.map((_, i) => i), kept: 0, near: 0, turned: 0, added: segments.length, dropped: 0 }
  const taken = new Set<number>()
  const ids: number[] = new Array(segments.length)
  let turned = 0
  segments.forEach((sg, i) => {
    const { key, forward } = endsKey(nodes, sg)
    // A one-way that now runs the other way can't be turned back, and keeping its number would swap its L and R, so a
    // spot saved on its left would land on its right: it gets a new number instead.
    const candidates = (prev.byEnds.get(key) ?? []).filter(
      (c) => !taken.has(c.id) && c.drivable === (sg.oneway !== null) && (sg.oneway !== 1 || c.forward === forward),
    )
    const match = candidates.find((c) => c.name === sg.name) ?? candidates[0]
    if (!match) return
    taken.add(match.id)
    ids[i] = match.id
    if (match.forward !== forward) turn(sg)
  })
  // Only two-way streets can turn around; a one-way runs in its legal direction.
  function turn(sg: Segment & { tags?: Record<string, string> }) {
    if (sg.oneway !== 0) return
    sg.nodes.reverse()
    if (sg.tags) sg.tags = swapSides(sg.tags)
    turned++
  }

  // The near match, for the rest: same street, ends moved a little. Closest pairs first, each number once.
  const pairs: { i: number; id: number; score: number; reversed: boolean }[] = []
  segments.forEach((sg, i) => {
    if (ids[i] !== undefined || !sg.name) return
    const sh = shapeOf(nodes, sg)
    const [cx, cy] = cellOf(sh.mid).split(',').map(Number)
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (const c of prev.byCell.get(`${x},${y}`) ?? []) {
          if (taken.has(c.id) || c.name !== sg.name || c.drivable !== (sg.oneway !== null)) continue
          if (dist(sh.mid, c.mid) > nearMidM(c.len)) continue
          const same = [dist(sh.a, c.a), dist(sh.b, c.b)]
          const rev = [dist(sh.a, c.b), dist(sh.b, c.a)]
          const reversed = rev[0] + rev[1] < same[0] + same[1]
          const ends = reversed ? rev : same
          if (Math.max(...ends) > NEAR_END_M) continue
          if (reversed && sg.oneway === 1) continue
          pairs.push({ i, id: c.id, score: ends[0] + ends[1] + dist(sh.mid, c.mid), reversed })
        }
  })
  let near = 0
  for (const p of pairs.sort((x, y) => x.score - y.score)) {
    if (ids[p.i] !== undefined || taken.has(p.id)) continue
    taken.add(p.id)
    ids[p.i] = p.id
    if (p.reversed) turn(segments[p.i])
    near++
  }
  let next = prev.next
  let added = 0
  for (let i = 0; i < segments.length; i++)
    if (ids[i] === undefined) {
      ids[i] = next++
      added++
    }
  let previousCount = 0
  for (const list of prev.byEnds.values()) previousCount += list.length
  return { ids, kept: taken.size, near, turned, added, dropped: previousCount - taken.size }
}

/**
 * Move a compiled dataset and scene from index numbering to the assigned numbers: segment `i` becomes segment
 * `ids[i]`, with empty slots for numbers not in use.
 */
export function renumber(dataset: Dataset, scene: Scene, ids: number[]): void {
  const size = ids.reduce((m, id) => Math.max(m, id + 1), 0)
  const segments: Segment[] = new Array(size)
  dataset.segments.forEach((sg, i) => (segments[ids[i]] = { ...sg, id: ids[i] }))
  dataset.segments = segments
  for (const f of dataset.blockFaces) {
    f.segment = ids[f.segment]
    f.id = `${f.segment}${f.side}`
  }
  dataset.blockFaces.sort((a, b) => a.segment - b.segment || (a.side < b.side ? -1 : a.side > b.side ? 1 : 0))
  for (const list of [scene.lots, scene.trees, scene.hydrants, scene.zones]) for (const row of list) row[0] = ids[row[0]]
}

/** How far off the centerline a curb is taken to be, to find the same curb on a redrawn street. */
const CURB_OFFSET_M = 6

/**
 * Block sides of the previous build that this one has no number for (the street was redrawn or a one-way turned
 * around), each mapped to the block side now along the same curb: the same street, nearest to a point 6 m off the old
 * centerline on that side, halfway along. Saved spots and history move over when the app loads (src/ui/movedFaces.ts).
 * Earlier entries carry over, so a phone that skipped a few builds follows the chain. A side with no counterpart within
 * 25 m is left out: that spot keeps its saved move time, and its block's rules are gone.
 */
export function movedFaces(prev: Dataset, next: Dataset, earlier: Record<string, string> = {}): Record<string, string> {
  const nextIds = new Set(next.blockFaces.map((f) => f.id))
  const byName = new Map<string, Dataset>()
  const named = (name: string) => {
    let ds = byName.get(name)
    if (!ds) {
      ds = { ...next, segments: next.segments.map((sg) => (sg.name === name ? sg : undefined!)), blockFaces: next.blockFaces.filter((f) => f.name === name) }
      byName.set(name, ds)
    }
    return ds
  }
  const out: Record<string, string> = { ...earlier }
  for (const f of prev.blockFaces) {
    if (nextIds.has(f.id)) continue
    const sg = prev.segments[f.segment]
    const pts = sg.nodes.map((n) => xy(prev.nodes[n]))
    // The point halfway along, and the direction of travel there.
    let left = shapeOf(prev.nodes, sg).len / 2
    let at: XY = pts[0]
    let dir: XY = [1, 0]
    for (let i = 1; i < pts.length; i++) {
      const l = dist(pts[i - 1], pts[i])
      if (l >= left && l > 0) {
        const t = left / l
        dir = [(pts[i][0] - pts[i - 1][0]) / l, (pts[i][1] - pts[i - 1][1]) / l]
        at = [pts[i - 1][0] + dir[0] * l * t, pts[i - 1][1] + dir[1] * l * t]
        break
      }
      left -= l
    }
    const s = f.side === 'L' ? 1 : -1
    const curb: XY = [at[0] - dir[1] * CURB_OFFSET_M * s, at[1] + dir[0] * CURB_OFFSET_M * s]
    const hit = nearestFace(named(sg.name), [curb[0] / 84_300, curb[1] / 110_540], 25)
    if (hit) out[f.id] = hit.face.id
  }
  // An entry whose target is gone now points on through its own entry, if it has one.
  for (const [from, to] of Object.entries(out)) if (!nextIds.has(to) && out[to]) out[from] = out[to]
  for (const [from, to] of Object.entries(out)) if (nextIds.has(from) || !nextIds.has(to)) delete out[from]
  return out
}
