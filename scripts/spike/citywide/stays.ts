// Per community district: faces, viable share, sweeps per week, typical stay and best stay within a 5-minute walk.
// node stays.ts <dataset.json> <nta.geojson> <borough|all> [homesPerDistrict]
import { readFileSync } from 'node:fs'
const R = new URL('../../../src/engine/', import.meta.url).href
const { Calendar } = await import(R + 'calendar.ts')
const { runwayHours } = await import(R + 'runway.ts')
const { buildWalkGraph, walkDistances, nearestNode, faceWalkMinutes } = await import(R + 'zones.ts')
const [file, ntaFile, boro, nHomes = '25'] = process.argv.slice(2)
const ds = JSON.parse(readFileSync(file, 'utf8'))
const nta = JSON.parse(readFileSync(ntaFile, 'utf8'))
type P = [number, number]
const pip = (p: P, poly: P[]) => {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const areas = nta.features
  .filter((f: any) => boro === 'all' || f.properties.boroname === boro)
  .map((f: any) => ({ cd: f.properties.cdtaname.replace(/ \(.*\)/, ''), rings: f.geometry.coordinates.map((poly: any) => poly[0]) }))
const where = (p: P) => areas.find((a: any) => a.rings.some((r: P[]) => pip(p, r)))?.cd ?? 'outside'
const mid = (f: any) => {
  const n = ds.segments[f.segment].nodes
  const a = ds.nodes[n[0]], b = ds.nodes[n.at(-1)]
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as P
}
const cal = new Calendar({ schoolHolidays: false, edits: {} })
// Seven evenings at 7 PM, Mon Jan 11 to Sun Jan 17 2027 (no ASP holidays that week).
const evenings = [11, 12, 13, 14, 15, 16, 17].map((d) => new Date(`2027-01-${d}T19:00:00-05:00`))
const stay = new Map<string, number>()
const sweeps = new Map<string, number>()
for (const f of ds.blockFaces) {
  if (f.disqualified) continue
  const hrs = evenings.map((t) => Math.min(runwayHours(f.rules, t, cal), Number(process.env.CAP_DAYS ?? 45) * 24))
  stay.set(f.id, hrs.reduce((a, b) => a + b, 0) / hrs.length / 24)
  sweeps.set(f.id, f.rules.filter((r: any) => r.kind === 'cleaning').reduce((n: number, r: any) => n + r.days.length, 0))
}
const g = buildWalkGraph(ds)
type Row = { faces: number; viable: number; noData: number; sweepSum: number; stays: number[]; best: number[] }
const rows = new Map<string, Row>()
const row = (k: string) => rows.get(k) ?? (rows.set(k, { faces: 0, viable: 0, noData: 0, sweepSum: 0, stays: [], best: [] }), rows.get(k)!)
const byCd = new Map<string, any[]>()
for (const f of ds.blockFaces) {
  const k = where(mid(f))
  const r = row(k)
  r.faces++
  if (f.disqualified === 'noData') r.noData++
  if (!f.disqualified) {
    r.viable++
    r.sweepSum += sweeps.get(f.id)!
    r.stays.push(stay.get(f.id)!)
    byCd.set(k, [...(byCd.get(k) ?? []), f])
  }
}
// Best stay within a 5-minute walk, from homes spread over each district's viable faces.
const t0 = performance.now()
let dijkstras = 0
for (const [k, faces] of byCd) {
  if (k === 'outside') continue
  const step = Math.max(1, Math.floor(faces.length / Number(nHomes)))
  for (let i = 0; i < faces.length; i += step) {
    const dist = walkDistances(g, nearestNode(ds, mid(faces[i])))
    dijkstras++
    let best = 0
    for (const f of ds.blockFaces) {
      if (f.disqualified) continue
      const s = stay.get(f.id)!
      if (s > best && faceWalkMinutes(ds, f, dist) <= 5) best = s
    }
    row(k).best.push(best)
  }
}
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN)
console.log(`${dijkstras} walk searches, ${((performance.now() - t0) / dijkstras).toFixed(0)} ms each`)
console.log('district | faces | viable % | noData % | sweeps/week per viable side | typical stay (days) | best in 5 min (days)')
const all: Row = { faces: 0, viable: 0, noData: 0, sweepSum: 0, stays: [], best: [] }
for (const [k, r] of [...rows].sort()) {
  all.faces += r.faces; all.viable += r.viable; all.noData += r.noData; all.sweepSum += r.sweepSum; all.stays.push(...r.stays); all.best.push(...r.best)
  console.log(`${k} | ${r.faces} | ${Math.round((r.viable / r.faces) * 100)} | ${Math.round((r.noData / r.faces) * 100)} | ${(r.sweepSum / r.viable).toFixed(2)} | ${avg(r.stays).toFixed(1)} | ${avg(r.best).toFixed(1)}`)
}
console.log(`ALL | ${all.faces} | ${Math.round((all.viable / all.faces) * 100)} | ${Math.round((all.noData / all.faces) * 100)} | ${(all.sweepSum / all.viable).toFixed(2)} | ${avg(all.stays).toFixed(1)} | ${avg(all.best).toFixed(1)}`)
