import type { Calendar } from '../engine/calendar.ts'
import type { LngLat } from '../engine/geo.ts'
import { sliceLine } from '../engine/line.ts'
import type { DrivenBlock, Route, RouteStop } from '../engine/router.ts'
import { nextTicketable, runwayHours } from '../engine/runway.ts'
import type { Dataset } from '../engine/types.ts'

/** A block to drive: the street, and the cross street it ends at. */
type Leg = { street: string; to: string }

/** Fixed demo drives, for showing the view without planning: `?demo=<name>`. */
const DEMOS: Record<string, { from: string; legs: Leg[]; checks: string[]; pastEndM: number }> = {
  // One block north on 7th Avenue, right onto Berkeley Place, through the 8th Avenue intersection.
  berkeley: {
    from: 'Union Street',
    legs: [
      { street: '7th Avenue', to: 'Berkeley Place' },
      { street: 'Berkeley Place', to: '8th Avenue' },
      { street: 'Berkeley Place', to: 'Plaza Street West' },
    ],
    checks: ['Berkeley Place'],
    pastEndM: 40,
  },
}

/**
 * A sample home address for each demo, since your own home pin is rarely on its route. 206 Berkeley Place is on the
 * south side, the right as you drive the one-way block from 7th toward 8th Avenue.
 */
export const DEMO_HOME: Record<string, string> = {
  berkeley: '206 Berkeley Place',
}

/** A hand-made route along named blocks, with its curbs to check as stops, or null if a block isn't found. */
export function demoRoute(name: string, ds: Dataset, cal: Calendar, now: Date): Route | null {
  const demo = DEMOS[name]
  if (!demo) return null
  const ends = new Map<number, number[]>()
  ds.segments.forEach((sg, i) => {
    if (sg.oneway === null) return
    for (const n of [sg.nodes[0], sg.nodes.at(-1)!]) ends.set(n, [...(ends.get(n) ?? []), i])
  })
  const meets = (node: number, street: string) => (ends.get(node) ?? []).some((i) => ds.segments[i].name === street)

  // Start where the first street meets `from`.
  let at = -1
  for (const [node, segs] of ends)
    if (segs.some((i) => ds.segments[i].name === demo.legs[0].street) && meets(node, demo.from)) at = node
  if (at < 0) return null

  const path: DrivenBlock[] = []
  const polyline: LngLat[] = []
  let startM = 0
  for (const leg of demo.legs) {
    const seg = ds.segments.findIndex((sg) => {
      if (!sg || sg.name !== leg.street || sg.oneway === null) return false
      const [a, b] = [sg.nodes[0], sg.nodes.at(-1)!]
      return (a === at && sg.oneway !== -1 && meets(b, leg.to)) || (b === at && sg.oneway === 0 && meets(a, leg.to))
    })
    if (seg < 0) return null
    const sg = ds.segments[seg]
    const dir: 1 | -1 = sg.nodes[0] === at ? 1 : -1
    const ids = dir === 1 ? sg.nodes : [...sg.nodes].reverse()
    polyline.push(...ids.slice(polyline.length ? 1 : 0).map((i) => ds.nodes[i]))
    path.push({ seg, dir, startM, m: sg.lengthM })
    startM += sg.lengthM
    at = ids.at(-1)!
  }

  // Stop shortly past the last block's start (through the intersection), not at its far end.
  const last = path.at(-1)!
  const totalM = last.startM + demo.pastEndM

  const stops: RouteStop[] = []
  path.forEach((b, edge) => {
    const sg = ds.segments[b.seg]
    if (!demo.checks.includes(sg.name) || stops.some((s) => s.edge === edge - 1)) return
    for (const side of ['R', 'L'] as const) {
      if (sg.oneway === 0 && side === (b.dir === 1 ? 'L' : 'R')) continue // oncoming curb
      const face = ds.blockFaces.find((f) => f.id === `${b.seg}${side}`)
      if (!face || face.disqualified) continue
      stops.push({
        faceId: face.id,
        bucket: 1,
        zone: 'green',
        nextTicket: nextTicketable(face.rules, now, cal)?.at ?? null,
        runwayHours: runwayHours(face.rules, now, cal),
        walkMinutes: 4,
        atM: b.startM,
        edge,
        worthChecking: true,
        look: sg.oneway === 1 ? 'both' : 'right',
      })
    }
  })

  return {
    polyline: sliceLine(polyline, 0, totalM),
    path,
    stops,
    buckets: [{ index: 1, label: 'Best', meetsTarget: true }],
    totalM,
    deadheadM: 0,
  }
}
