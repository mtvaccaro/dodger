// Keeps segment numbers the same from one data build to the next. A block-face is `${segment}${side}`, and the app
// saves those (the parked car, its history, routes), so a rebuild that renumbered segments would move saved spots to
// other blocks. Each new segment is matched to the previous build's by its two end points and its name; a match keeps
// the old number and the old direction, so its left and right curbs stay the same. New segments get numbers past the
// previous build's highest. Numbers of segments that are gone are never reused: those slots stay empty (null in the
// whole-file JSON, absent from tiles).
import type { LngLat } from '../../src/engine/geo.ts'
import type { Dataset, Scene, Segment } from '../../src/engine/types.ts'

/** End points closer than about a meter count as the same point. */
const pointKey = (p: LngLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`

function endsKey(nodes: LngLat[], sg: Segment): { key: string; forward: boolean } {
  const a = pointKey(nodes[sg.nodes[0]])
  const b = pointKey(nodes[sg.nodes.at(-1)!])
  return a <= b ? { key: `${a}|${b}`, forward: true } : { key: `${b}|${a}`, forward: false }
}

/** The previous build, if any: its segments by end points, and its nodes by position. */
export type PreviousIds = {
  byEnds: Map<string, { id: number; name: string; drivable: boolean; forward: boolean }[]>
  next: number
  nodesAt: Map<string, number[]>
  nextNode: number
}

const nodeKey = (p: LngLat) => `${p[0]},${p[1]}`

export function indexPrevious(prev: Dataset): PreviousIds {
  const byEnds: PreviousIds['byEnds'] = new Map()
  let max = -1
  prev.segments.forEach((sg) => {
    if (!sg) return
    max = Math.max(max, sg.id)
    const { key, forward } = endsKey(prev.nodes, sg)
    const list = byEnds.get(key) ?? []
    list.push({ id: sg.id, name: sg.name, drivable: sg.oneway !== null, forward })
    byEnds.set(key, list)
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
  return { byEnds, next: max + 1, nodesAt, nextNode: maxNode + 1 }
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
): { ids: number[]; kept: number; turned: number; added: number; dropped: number } {
  if (!prev) return { ids: segments.map((_, i) => i), kept: 0, turned: 0, added: segments.length, dropped: 0 }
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
    // Only two-way streets can turn around; a one-way runs in its legal direction.
    if (match.forward !== forward && sg.oneway === 0) {
      sg.nodes.reverse()
      if (sg.tags) sg.tags = swapSides(sg.tags)
      turned++
    }
  })
  let next = prev.next
  let added = 0
  for (let i = 0; i < segments.length; i++)
    if (ids[i] === undefined) {
      ids[i] = next++
      added++
    }
  let previousCount = 0
  for (const list of prev.byEnds.values()) previousCount += list.length
  return { ids, kept: taken.size, turned, added, dropped: previousCount - taken.size }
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
