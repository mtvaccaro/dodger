import type { LngLat } from './geo.ts'
import type { BlockFace, Dataset } from './types.ts'

const LAT0 = 40.672
const KX = 111_320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110_540

export type FaceHit = { face: BlockFace; distM: number }

/**
 * The block-face a parked car at `p` is on: nearest drivable segment, curb side from which side of the
 * centerline the point falls. Returns null when no block-face is within `maxM`.
 */
export function nearestFace(ds: Dataset, p: LngLat, maxM = 40): FaceHit | null {
  const px = p[0] * KX
  const py = p[1] * KY
  const faces = new Map(ds.blockFaces.map((f) => [f.id, f]))
  let best: FaceHit | null = null
  for (const sg of ds.segments) {
    if (sg.oneway === null) continue
    if (!faces.has(`${sg.id}L`)) continue
    for (let i = 1; i < sg.nodes.length; i++) {
      const [ax, ay] = [ds.nodes[sg.nodes[i - 1]][0] * KX, ds.nodes[sg.nodes[i - 1]][1] * KY]
      const [bx, by] = [ds.nodes[sg.nodes[i]][0] * KX, ds.nodes[sg.nodes[i]][1] * KY]
      const dx = bx - ax
      const dy = by - ay
      const l2 = dx * dx + dy * dy
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
      if (d > maxM || (best && d >= best.distM)) continue
      const side = dx * (py - ay) - dy * (px - ax) > 0 ? 'L' : 'R'
      const face = faces.get(`${sg.id}${side}`)
      if (face) best = { face, distM: d }
    }
  }
  return best
}
