import { describe, expect, it } from 'vitest'
import { Calendar } from '../src/engine/calendar.ts'
import { haversineMeters } from '../src/engine/geo.ts'
import { DEFAULT_ROUTE, buildDriveGraph, facesCovered, planRoute, type RouteParams } from '../src/engine/router.ts'
import { parseSign } from '../src/engine/signs.ts'
import { driveSteps as stepsOf } from '../src/engine/steps.ts'
import { nyInstant } from '../src/engine/time.ts'
import type { Rule } from '../src/engine/types.ts'
import { computeWalkZones } from '../src/engine/zones.ts'
import { gridDataset } from './fixture.ts'

const sign = (s: string): Rule[] => {
  const r = parseSign(s)
  if (r.status !== 'rules') throw new Error(s)
  return r.rules
}
const cleaning = (day: string) => sign(`NO PARKING (SANITATION BROOM SYMBOL) ${day} 9AM-10:30AM`)
const cal = new Calendar({ schoolHolidays: true })
// Monday Jan 25 2027, 11 AM (no holidays nearby; Jan 18 is MLK Day).
const MON = nyInstant(2027, 1, 25, 11 * 60)

function params(ds: ReturnType<typeof gridDataset>, extra: Partial<RouteParams> = {}): RouteParams {
  return { ...DEFAULT_ROUTE, start: ds.nodes[0], startAt: MON, carCurbM: 6.4, minRunwayHours: 0, ...extra }
}

describe('facesCovered', () => {
  it('counts both curbs on one-way streets and only the right curb on two-way streets', () => {
    const ds = gridDataset({ oneway: { '0-1': 1 } })
    expect(facesCovered(ds, 0, 1, false)).toEqual(['0L', '0R'])
    expect(facesCovered(ds, 0, 1, true)).toEqual(['0R'])
    expect(facesCovered(ds, 1, 1, false)).toEqual(['1R'])
    expect(facesCovered(ds, 1, -1, false)).toEqual(['1L'])
  })
})

describe('planRoute', () => {
  it('never drives a one-way street backwards', () => {
    // Every street one-way, circulating like Park Slope: A east, B west, C west, 1 Ave south, 2 Ave north, 3 Ave north.
    const ds = gridDataset({
      oneway: Object.fromEntries(
        ['0-1', '1-2', '3-4', '4-5', '6-7', '7-8', '0-3', '3-6', '1-4', '4-7', '2-5', '5-8'].map((k) => [
          k,
          1 as const,
        ]),
      ),
    })
    const flip = (id: number) => (ds.segments[id].nodes = [...ds.segments[id].nodes].reverse())
    for (const id of [2, 3, 4, 5, 6, 7]) flip(id) // B St, C St west; 1 Ave south
    const walk = computeWalkZones(ds, ds.nodes[4], { green: 5, yellow: 9, red: 14 })
    const route = planRoute(ds, walk, cal, params(ds))
    const g = buildDriveGraph(ds)
    // Every consecutive pair of polyline vertices must follow a legal edge.
    const legal = new Set([...g.values()].flat().map((e) => `${e.from}>${e.to}`))
    const idx = new Map(ds.nodes.map((p, i) => [p.join(), i]))
    for (let i = 1; i < route.polyline.length; i++) {
      const a = idx.get(route.polyline[i - 1].join())!
      const b = idx.get(route.polyline[i].join())!
      expect(legal.has(`${a}>${b}`)).toBe(true)
    }
    expect(route.stops.length).toBe(ds.blockFaces.length)
  })

  it('leaves out block sides with no rules on file and counts them', () => {
    const ds = gridDataset()
    for (const id of ['4L', '4R', '9L']) {
      const f = ds.blockFaces.find((b) => b.id === id)!
      f.rules = []
      f.disqualified = 'noData'
    }
    const walk = computeWalkZones(ds, ds.nodes[4], { green: 5, yellow: 9, red: 14 })
    const route = planRoute(ds, walk, cal, params(ds))
    const stops = new Set(route.stops.map((s) => s.faceId))
    for (const id of ['4L', '4R', '9L']) expect(stops.has(id)).toBe(false)
    expect(route.noRules).toBe(3)
  })

  it('sweeps the longest-runway bucket first, Green before Yellow', () => {
    // On Monday 11 AM, a Monday-cleaning block is good for a week; a Tuesday block only until tomorrow.
    const rules: Record<string, Rule[]> = {}
    for (let s = 0; s < 12; s++) {
      rules[`${s}L`] = cleaning('TUESDAY')
      rules[`${s}R`] = cleaning('TUESDAY')
    }
    rules['5L'] = cleaning('MONDAY') // B St east block, far side
    rules['5R'] = cleaning('MONDAY')
    rules['11R'] = cleaning('MONDAY') // 3 Ave north block
    const ds = gridDataset({ rules })
    const walk = computeWalkZones(ds, ds.nodes[0], { green: 3, yellow: 9, red: 14 })
    const route = planRoute(ds, walk, cal, params(ds))
    expect(route.buckets[0].label).toMatch(/Mon, Feb 1/)
    const firstThree = route.stops.slice(0, 3).map((s) => s.bucket)
    expect(firstThree.every((b) => b === 1) || route.stops.filter((s) => s.bucket === 1).length === 3).toBe(true)
    const bucket1Order = route.stops.filter((s) => s.bucket === 1).map((s) => s.zone)
    const firstYellow = bucket1Order.indexOf('yellow')
    expect(firstYellow === -1 || bucket1Order.slice(firstYellow).every((z) => z !== 'green')).toBe(true)
    // Every Monday face is reached before any Tuesday face is targeted on purpose.
    const lastMonday = Math.max(...route.stops.filter((s) => s.bucket === 1).map((s) => s.atM))
    expect(lastMonday).toBeLessThan(route.totalM)
  })

  it('flags Just Swept blocks and puts them first', () => {
    const rules: Record<string, Rule[]> = {}
    for (let s = 0; s < 12; s++) {
      rules[`${s}L`] = cleaning('WEDNESDAY')
      rules[`${s}R`] = cleaning('WEDNESDAY')
    }
    rules['3R'] = cleaning('MONDAY') // cleaning 9–10:30 today
    const ds = gridDataset({ rules })
    const walk = computeWalkZones(ds, ds.nodes[0], { green: 9, yellow: 12, red: 14 })
    const route = planRoute(ds, walk, cal, params(ds, { startAt: nyInstant(2027, 1, 25, 10 * 60 + 15) }))
    const first = route.stops.find((s) => s.justSweptUntil)
    expect(first?.faceId).toBe('3R')
    expect(first?.justSweptUntil?.toISOString()).toBe(nyInstant(2027, 1, 25, 10 * 60 + 30).toISOString())
    expect(route.stops.filter((s) => s.bucket === 1)[0].faceId).toBe('3R')
  })

  it('drops faces below the minimum runway and honors a target move time', () => {
    const rules: Record<string, Rule[]> = {}
    for (let s = 0; s < 12; s++) {
      rules[`${s}L`] = cleaning('TUESDAY')
      rules[`${s}R`] = cleaning('THURSDAY')
    }
    const ds = gridDataset({ rules })
    const walk = computeWalkZones(ds, ds.nodes[0], { green: 9, yellow: 12, red: 14 })
    const quick = planRoute(ds, walk, cal, params(ds, { minRunwayHours: 24 }))
    expect(quick.stops.every((s) => s.faceId.endsWith('R'))).toBe(true)
    const target = nyInstant(2027, 1, 27, 9 * 60)
    const t = planRoute(ds, walk, cal, params(ds, { target }))
    expect(t.buckets[0].meetsTarget).toBe(true)
    expect(t.stops.filter((s) => s.bucket === 1).every((s) => s.faceId.endsWith('R'))).toBe(true)
  })
})

describe('driveSteps', async () => {
  const { driveSteps } = await import('../src/engine/steps.ts')
  it('lists stops in driving order with contiguous legs ending on the stop’s street', () => {
    const ds = gridDataset({})
    const walk = computeWalkZones(ds, ds.nodes[4], { green: 5, yellow: 9, red: 14 })
    const route = planRoute(ds, walk, cal, params(ds))
    const steps = driveSteps(route, ds, { green: 5, yellow: 9, red: 14 })
    expect(steps.every((s) => s.score >= 0 && s.score <= 100)).toBe(true)
    expect(steps.length).toBeGreaterThan(3)
    expect(steps[0].fromM).toBe(0)
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].fromM).toBe(steps[i - 1].toM)
      expect(steps[i].edge).toBeGreaterThan(steps[i - 1].edge)
    }
    for (const s of steps) {
      expect(s.via.at(-1)).toBe(ds.segments[route.path![s.edge].seg].name)
      for (const stop of s.stops) expect(stop.faceId.startsWith(String(route.path![s.edge].seg))).toBe(true)
      expect(s.turns).toHaveLength(s.via.length)
      expect(s.blockM).toBe(route.path![s.edge].startM)
    }
  })

  it('says why a curb is not worth a look', () => {
    const zones = { green: 5, yellow: 9, red: 14 }
    // A St (0-1) one-way east; its left (north) curb is a bus stop.
    const ds = gridDataset({ oneway: { '0-1': 1 } })
    ds.blockFaces.find((f) => f.id === '0L')!.disqualified = 'noStopping'
    const walk = computeWalkZones(ds, ds.nodes[4], zones)
    const route = planRoute(ds, walk, cal, params(ds))
    const steps = driveSteps(route, ds, zones)
    for (const s of steps) {
      expect(s.curbs.map((c) => c.side)).toEqual(['left', 'right'])
      expect(s.curbs.some((c) => c.state === 'best')).toBe(true)
      const seg = ds.segments[route.path![s.edge].seg]
      // Two-way street: the left curb is across oncoming traffic.
      if (seg.oneway === 0) expect(s.curbs[0]).toMatchObject({ state: 'cant', why: 'oncoming' })
    }
    const onA = steps.find((s) => route.path![s.edge].seg === 0)!
    expect(onA.curbs[0]).toMatchObject({ state: 'out', why: { why: 'noParking', rule: 'noStopping' } })
  })

  it('goes around the block instead of making U-turns', () => {
    // Every curb on the two-way grid: checking both sides of a street means driving it both ways.
    const ds = gridDataset({})
    const walk = computeWalkZones(ds, ds.nodes[4], { green: 5, yellow: 9, red: 14 })
    const path = planRoute(ds, walk, cal, params(ds)).path!
    const uturns = path.filter((b, i) => i > 0 && path[i - 1].seg === b.seg && path[i - 1].dir !== b.dir)
    expect(uturns).toEqual([])
  })
})

describe('starting mid-block', () => {
  const zones = { green: 30, yellow: 40, red: 50 }
  /** A point `t` of the way along A St, from node 0 toward node 1, at the curb. */
  const on = (ds: ReturnType<typeof gridDataset>, t: number): [number, number] => [
    ds.nodes[0][0] + (ds.nodes[1][0] - ds.nodes[0][0]) * t,
    ds.nodes[0][1] + 0.00004,
  ]

  it('starts on the block the car is parked on, toward its nearer end', () => {
    const ds = gridDataset()
    const walk = computeWalkZones(ds, ds.nodes[4], zones)
    for (const [t, dir] of [
      [0.7, 1],
      [0.3, -1],
    ] as const) {
      const route = planRoute(ds, walk, cal, params(ds, { start: on(ds, t) }))
      expect(route.path![0]).toMatchObject({ seg: 0, dir })
    }
  })

  it('draws and measures the drive from the car, not the corner behind it', () => {
    const ds = gridDataset()
    const walk = computeWalkZones(ds, ds.nodes[4], zones)
    const car = on(ds, 0.3)
    const route = planRoute(ds, walk, cal, params(ds, { start: car }))
    // The line begins beside the car, at the curb's offset from the centerline.
    expect(haversineMeters(route.polyline[0], car)).toBeLessThan(6)
    // The first block starts behind 0 by as far as the car is along it; the rest follow on from there.
    const [first, second] = route.path!
    expect(first.startM).toBeLessThan(0)
    expect(Math.abs(second.startM - (first.startM + first.m))).toBeLessThanOrEqual(1)
    for (const s of route.stops) expect(s.atM).toBeGreaterThanOrEqual(0)
  })

  it('drives a one-way block the legal way, even toward its far end', () => {
    const ds = gridDataset({ oneway: { '0-1': 1 } })
    const walk = computeWalkZones(ds, ds.nodes[4], zones)
    const route = planRoute(ds, walk, cal, params(ds, { start: on(ds, 0.3) }))
    expect(route.path![0]).toMatchObject({ seg: 0, dir: 1 })
  })
})

describe('metered curbs', () => {
  const meter = () => sign('2 HMP 8AM-7PM EXCEPT SUNDAY')
  const zones = { green: 30, yellow: 40, red: 50 }
  /** Every curb cleaned Tuesday mornings; the ones listed are also metered. */
  const grid = (metered: (id: string) => boolean) => {
    const rules: Record<string, Rule[]> = {}
    for (let s = 0; s < 12; s++)
      for (const side of ['L', 'R']) {
        const id = `${s}${side}`
        rules[id] = [...cleaning('TUESDAY'), ...(metered(id) ? meter() : [])]
      }
    return gridDataset({ rules })
  }

  it('leaves metered curbs out unless asked for', () => {
    const ds = grid((id) => id !== '11R')
    const walk = computeWalkZones(ds, ds.nodes[0], zones)
    const route = planRoute(ds, walk, cal, params(ds, { minRunwayHours: 12 }))
    expect(route.stops.map((s) => s.faceId)).toEqual(['11R'])
    expect(route.stops.some((s) => s.meter)).toBe(false)
  })

  it('offers them with the meter hours, scored on the rules besides the meter', () => {
    const ds = grid((id) => id !== '11R')
    const walk = computeWalkZones(ds, ds.nodes[0], zones)
    const route = planRoute(ds, walk, cal, params(ds, { minRunwayHours: 12, includeMetered: true }))
    expect(route.stops.length).toBe(24)
    const paid = route.stops.find((s) => s.faceId === '0R')!
    // Monday 11 AM: the meter is running now until 7 PM; the next ticket is Tuesday's street cleaning.
    expect(paid.meter?.payFrom?.getTime()).toBeLessThanOrEqual(MON.getTime())
    expect(paid.meter?.payUntil).toEqual(nyInstant(2027, 1, 25, 19 * 60))
    expect(paid.meter?.rules[0].kind).toBe('meter')
    expect(paid.nextTicket).toEqual(nyInstant(2027, 1, 26, 9 * 60))
    expect(route.stops.find((s) => s.faceId === '11R')!.meter).toBeUndefined()
  })

  it('says when paying starts if the meter is off now', () => {
    const ds = grid(() => true)
    const walk = computeWalkZones(ds, ds.nodes[0], zones)
    // Monday 9 PM: free until 8 AM, eleven hours, which is short of the twelve asked for.
    const startAt = nyInstant(2027, 1, 25, 21 * 60)
    expect(planRoute(ds, walk, cal, params(ds, { startAt, minRunwayHours: 12 })).stops).toEqual([])
    const route = planRoute(ds, walk, cal, params(ds, { startAt, minRunwayHours: 12, includeMetered: true }))
    expect(route.stops[0].meter?.payFrom).toEqual(nyInstant(2027, 1, 26, 8 * 60))
  })

  it('asks a metered curb to stay legal only for a short stop, in a bucket of its own', () => {
    const ds = grid(() => true)
    const walk = computeWalkZones(ds, ds.nodes[0], zones)
    const p = (startAt: Date) => params(ds, { startAt, minRunwayHours: 24, includeMetered: true })
    // Tuesday's cleaning at 9 AM: two hours away at 7 AM is enough, ninety minutes at 7:30 is not.
    const early = planRoute(ds, walk, cal, p(nyInstant(2027, 1, 26, 7 * 60)))
    expect(early.stops.length).toBe(24)
    expect(early.buckets).toEqual([{ index: 1, label: 'Metered: pay to park', meetsTarget: false, metered: true }])
    expect(planRoute(ds, walk, cal, p(nyInstant(2027, 1, 26, 7 * 60 + 30))).stops).toEqual([])
  })

  // Segments: 0-1 A St, 2-3 B St, 4-5 C St, 6-7 1 Ave, 8-9 2 Ave, 10-11 3 Ave. Node 0 is the destination's corner.
  it('checks a metered curb first when it saves real time over the likely free spot', () => {
    // The drive starts at the far corner (node 8). A St and 1 Ave by the destination are metered; the free curbs are
    // on C St and 3 Ave, three or four blocks' walk away.
    const free = new Set(['4L', '4R', '5L', '5R', '10L', '10R', '11L', '11R'])
    const ds = grid((id) => !free.has(id))
    const walk = computeWalkZones(ds, ds.nodes[0], zones)
    const p = params(ds, { start: ds.nodes[8], minRunwayHours: 12, includeMetered: true })
    const stops = planRoute(ds, walk, cal, p).stops
    const at = (id: string) => stops.findIndex((s) => s.faceId === id)
    expect(stops[at('0L')].meter?.savesMinutes).toBeGreaterThanOrEqual(5)
    // Straight to the meters by the destination; 3 Ave's free curbs only after.
    expect(at('0L')).toBeLessThan(at('10R'))
    expect(at('0L')).toBeLessThan(at('11R'))
  })

  it('leaves the free curbs first when a meter saves little', () => {
    // Free curbs on 1 Ave, right by the destination: the meters on A St save a minute or two, so the drive is the
    // same as without them, with meters only after.
    const free = new Set(['6L', '6R', '7L', '7R'])
    const ds = grid((id) => !free.has(id))
    const walk = computeWalkZones(ds, ds.nodes[0], zones)
    const p = params(ds, { start: ds.nodes[8], minRunwayHours: 12 })
    const withMeters = planRoute(ds, walk, cal, { ...p, includeMetered: true })
    const without = planRoute(ds, walk, cal, p)
    expect(Math.max(...withMeters.stops.map((s) => s.meter?.savesMinutes ?? 0))).toBeLessThan(5)
    const atM = (r: ReturnType<typeof planRoute>) => [...free].map((f) => r.stops.find((s) => s.faceId === f)!.atM)
    expect(atM(withMeters)).toEqual(atM(without))
  })

  it('scores a metered curb below a free one across the street', () => {
    // A St (0-1) one-way east, so both of its curbs are checked together; only the north one is metered.
    const ds = gridDataset({ oneway: { '0-1': 1 } })
    for (const f of ds.blockFaces) f.rules = [...cleaning('TUESDAY'), ...(f.id === '0L' ? meter() : [])]
    const walk = computeWalkZones(ds, ds.nodes[0], zones)
    const route = planRoute(ds, walk, cal, params(ds, { minRunwayHours: 12, includeMetered: true }))
    const onA = stepsOf(route, ds, zones).find((s) => s.stops.some((x) => x.faceId === '0L'))!
    expect(onA.sides.map((x) => x.faceId)).toEqual(['0R', '0L'])
    expect(onA.sides[1].score).toBeLessThan(onA.sides[0].score)
  })
})
