import { describe, expect, it } from 'vitest'
import { Calendar } from '../src/engine/calendar.ts'
import { DEFAULT_ROUTE, buildDriveGraph, facesCovered, planRoute, type RouteParams } from '../src/engine/router.ts'
import { parseSign } from '../src/engine/signs.ts'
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
