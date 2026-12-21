// Router benchmark: node bench.ts <dataset.json> <label> [lng,lat ...]
import { readFileSync } from 'node:fs'
const R = new URL('../../../src/engine/', import.meta.url).href
const { Calendar } = await import(R + 'calendar.ts')
const { buildDriveGraph, planRoute, DEFAULT_ROUTE } = await import(R + 'router.ts')
const { buildWalkGraph, computeWalkZones, DEFAULT_ZONES } = await import(R + 'zones.ts')
const [file, label, ...pts] = process.argv.slice(2)
const homes = pts.map((s) => s.split(',').map(Number) as [number, number])
const ms = (t: number) => (performance.now() - t).toFixed(0)
const h0 = process.memoryUsage().heapUsed
let t = performance.now()
const text = readFileSync(file, 'utf8')
const ds = JSON.parse(text)
const tParse = ms(t)
const heap = ((process.memoryUsage().heapUsed - h0) / 1e6).toFixed(0)
t = performance.now()
const walkGraph = buildWalkGraph(ds)
const driveGraph = buildDriveGraph(ds)
const tGraph = ms(t)
const cal = new Calendar({ schoolHolidays: false, edits: {} })
const rows: string[] = []
for (const home of homes) {
  let t1 = performance.now()
  const walk = computeWalkZones(ds, home, DEFAULT_ZONES, walkGraph)
  const tWalk = ms(t1)
  const times: number[] = []
  let route: any
  for (let i = 0; i < 3; i++) {
    t1 = performance.now()
    route = planRoute(ds, walk, cal, { ...DEFAULT_ROUTE, start: home, startAt: new Date('2027-01-11T19:00:00-05:00'), carCurbM: 5 }, driveGraph)
    times.push(performance.now() - t1)
  }
  rows.push(`  home ${home}: walk zones ${tWalk} ms, plan first ${times[0].toFixed(0)} / later ${times[2].toFixed(0)} ms, stops ${route.stops?.length ?? '?'}`)
}
console.log(`${label}: ${(text.length / 1e6).toFixed(1)} MB, ${ds.nodes.length} nodes, ${ds.segments.length} segments, ${ds.blockFaces.length} faces; parse ${tParse} ms (+${heap} MB heap), graphs ${tGraph} ms`)
console.log(rows.join('\n'))
