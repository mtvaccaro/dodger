// Draws every block side in public/data/parkslope.json as a curb line for the landing page,
// and writes site/graphics/curbs.json, plus site/graphics/asp.json from the app's ASP calendar. Run after `npm run build-data`:
//   node scripts/site/curbs.mjs
// Each curb is [path, sweepDays, parkable, sweeps, street, from, to, curb metres]:
// sweepDays is a bitmask (bit 1 = Monday … bit 6 = Saturday),
// parkable is 0 for block sides Dodger never routes to (no standing, reserved and so on),
// sweeps lists each street-cleaning window flat as day, start, end (minutes after midnight).
// The landing page's curb map and The Curb's live strip read it. The sweep clock story (site/curb/sweep-clock/) reads
// site/graphics/curbs-parkslope.json, a frozen Park Slope-only copy, because its numbers are Park Slope's.
import { readFileSync, writeFileSync } from 'node:fs'

const d = JSON.parse(readFileSync(new URL('../../public/data/parkslope.json', import.meta.url)))
// Unused segment numbers are null (scripts/build-data/stableIds.ts): make them holes, which forEach and map skip.
d.segments.forEach((s, i) => s === null && delete d.segments[i])
const M = 111320 // metres per degree of latitude
const lat0 = 40.673, k = Math.cos(lat0 * Math.PI / 180)
const UNIT = 2.6 // metres per SVG unit
const OFFSET = 5 // metres from the centreline to the curb

let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
const proj = ([lon, lat]) => [lon * k * M / UNIT, -lat * M / UNIT]

const curbs = d.blockFaces.map(f => {
  const pts = d.segments[f.segment].nodes.map(n => proj(d.nodes[n]))
  // Shift each point to the face's side of the street. L is left of the segment's node order.
  const sign = f.side === 'L' ? -1 : 1
  const off = pts.map((p, i) => {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)]
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1
    // In screen space y points down, so the left normal of (dx, dy) is (dy, -dx).
    return [p[0] + sign * -dy / len * (OFFSET / UNIT), p[1] + sign * dx / len * (OFFSET / UNIT)]
  })
  for (const [x, y] of off) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  let days = 0
  const sweeps = []
  for (const r of f.rules) if (r.kind === 'cleaning') for (const day of r.days) { days |= 1 << day; sweeps.push(day, r.start, r.end) }
  return { off, days, parkable: f.disqualified ? 0 : 1, sweeps, name: f.name, from: f.from, to: f.to, m: Math.round(f.curbM) }
})

const pad = 6
const r = v => Math.round(v * 10) / 10
const out = {
  w: Math.ceil(maxX - minX + pad * 2),
  h: Math.ceil(maxY - minY + pad * 2),
  curbs: curbs.map(c => ['M' + c.off.map(([x, y]) => `${r(x - minX + pad)} ${r(y - minY + pad)}`).join('L'), c.days, c.parkable, c.sweeps, c.name, c.from, c.to, c.m]),
}
writeFileSync(new URL('../../site/graphics/curbs.json', import.meta.url), JSON.stringify(out))

// The ASP suspension calendar the app ships, for The Curb's live strip (site/curb/index.html): [[date, name], …].
const { DEFAULT_CALENDAR } = await import('../../src/engine/calendarData.ts')
writeFileSync(new URL('../../site/graphics/asp.json', import.meta.url), JSON.stringify(DEFAULT_CALENDAR.asp.map(a => [a.date, a.name])))

const parkable = d.blockFaces.filter(f => !f.disqualified)
console.log(`${out.curbs.length} curbs, ${out.w}x${out.h}`)
console.log('signs', d.blockFaces.reduce((a, f) => a + f.signCount, 0), 'hydrants', d.blockFaces.reduce((a, f) => a + f.hydrants, 0))
console.log('legal miles', (parkable.reduce((a, f) => a + f.usableM, 0) / 1609.34).toFixed(1))
for (let day = 1; day <= 6; day++) console.log('day', day, out.curbs.filter(c => c[1] & (1 << day)).length)
