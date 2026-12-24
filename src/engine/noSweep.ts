import type { BlockFace, Dataset } from './types.ts'

/** How far around a block to look for sweeping, in meters. */
export const NO_SWEEP_RADIUS_M = 400
/** Below this share of swept block sides nearby, an area counts as having no alternate side parking. */
export const NO_SWEEP_SHARE = 0.1

const KX = 84_300
const KY = 110_540
const CELL = 200

const swept = (f: BlockFace) => f.rules.some((r) => r.kind === 'cleaning')

/**
 * Block sides with no rules on file, in an area where almost nothing is swept (east Queens, the northeast Bronx,
 * southeast Brooklyn), are most likely on streets with no alternate side parking at all. Those get `noSweep` and lose
 * their `noData` mark, so they're offered as long stays. A lone unsigned side among swept blocks is more likely a gap
 * in DOT's record and stays `noData`. In place, and safe to run again after more tiles load: a side it cleared earlier
 * is looked at again.
 */
export function markNoSweepAreas(ds: Dataset): void {
  const at = new Map<BlockFace, [number, number]>()
  const grid = new Map<string, BlockFace[]>()
  for (const f of ds.blockFaces) {
    const sg = ds.segments[f.segment]
    const a = sg && ds.nodes[sg.nodes[0]]
    const b = sg && ds.nodes[sg.nodes[sg.nodes.length - 1]]
    if (!a || !b) continue
    const p: [number, number] = [((a[0] + b[0]) / 2) * KX, ((a[1] + b[1]) / 2) * KY]
    at.set(f, p)
    const k = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`
    let list = grid.get(k)
    if (!list) grid.set(k, (list = []))
    list.push(f)
  }
  const reach = Math.ceil(NO_SWEEP_RADIUS_M / CELL)
  const r2 = NO_SWEEP_RADIUS_M ** 2
  for (const f of ds.blockFaces) {
    if (f.disqualified !== 'noData' && !f.noSweep) continue
    const p = at.get(f)
    if (!p) continue
    const cx = Math.floor(p[0] / CELL)
    const cy = Math.floor(p[1] / CELL)
    let near = 0
    let sweptNear = 0
    for (let dx = -reach; dx <= reach; dx++)
      for (let dy = -reach; dy <= reach; dy++)
        for (const g of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (g.disqualified === 'notParking') continue
          const q = at.get(g)!
          if ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 > r2) continue
          near++
          if (swept(g)) sweptNear++
        }
    const none = sweptNear / Math.max(1, near) < NO_SWEEP_SHARE
    f.noSweep = none || undefined
    f.disqualified = none ? null : 'noData'
  }
}
