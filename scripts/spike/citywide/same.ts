import { readFileSync } from 'node:fs'
const R = new URL('../../../src/engine/', import.meta.url).href
const { Calendar } = await import(R + 'calendar.ts')
const { planRoute, DEFAULT_ROUTE } = await import(R + 'router.ts')
const { computeWalkZones, DEFAULT_ZONES } = await import(R + 'zones.ts')
const [a, b, ...homes] = process.argv.slice(2)
const cal = new Calendar({ schoolHolidays: false, edits: {} })
const run = (file: string, home: [number, number]) => {
  const ds = JSON.parse(readFileSync(file, 'utf8'))
  const walk = computeWalkZones(ds, home, DEFAULT_ZONES)
  const r = planRoute(ds, walk, cal, { ...DEFAULT_ROUTE, start: home, startAt: new Date('2027-01-11T19:00:00-05:00'), carCurbM: 5 })
  const byId = new Map(ds.blockFaces.map((f: any) => [f.id, f]))
  return r.stops.map((s: any) => { const f: any = byId.get(s.faceId ?? s.face ?? s.id); return f ? `${f.name}|${f.from}|${f.to}|${f.side}` : JSON.stringify(Object.keys(s)) })
}
for (const h of homes) {
  const home = h.split(',').map(Number) as [number, number]
  const x = run(a, home), y = run(b, home)
  const same = x.length === y.length && x.every((v: string, i: number) => v === y[i])
  console.log(h, x.length, y.length, same ? 'identical' : 'differ', x[0])
}
