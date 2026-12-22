// Draws the Welcome screen's header map (src/ui/brand/welcome-map.svg) from the Park Slope dataset: streets in dark
// gray, block faces in the map's legal green and sweep red, and one yellow route through them. A static file, so the
// first screen needs no tiles and works offline. Rerun after `npm run build-data` if the streets change:
//   node scripts/site/welcome-map.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const ds = JSON.parse(readFileSync('public/data/parkslope.json', 'utf8'))
// Unused segment numbers are null (scripts/build-data/stableIds.ts): make them holes, which forEach and map skip.
ds.segments.forEach((s, i) => s === null && delete ds.segments[i])

/** A polyline moved sideways by d px: + to the left of travel, matching the dataset's L side. */
function offset(p, d) {
  return p.map((q, i) => {
    const a = p[Math.max(0, i - 1)]
    const b = p[Math.min(p.length - 1, i + 1)]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    // Screen y points down, so the left normal of (dx, dy) is (dy, -dx).
    return [q[0] + (dy / len) * d, q[1] - (dx / len) * d]
  })
}

function trim(p, t) {
  const total = p.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0)
  if (total < t * 3) return null
  const at = (dist) => {
    let left = dist
    for (let i = 1; i < p.length; i++) {
      const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])
      if (left <= l) {
        const k = l ? left / l : 0
        return [i, [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k]]
      }
      left -= l
    }
    return [p.length - 1, p[p.length - 1]]
  }
  const [i0, a] = at(t)
  const [i1, b] = at(total - t)
  return [a, ...p.slice(i0, i1), b]
}

// The route: shortest paths over the street graph through a few corners, drawn as one yellow line.
const adj = new Map()
for (const s of ds.segments) {
  if (!s) continue
  const a = s.nodes[0]
  const b = s.nodes[s.nodes.length - 1]
  for (const [u, v, nodes] of [
    [a, b, s.nodes],
    [b, a, [...s.nodes].reverse()],
  ]) {
    if (!adj.has(u)) adj.set(u, [])
    adj.get(u).push({ to: v, w: s.lengthM, nodes })
  }
}
// Only corners on the main street network, so every pair of corners has a path between them.
const main = (() => {
  let best = new Set()
  const seen = new Set()
  for (const start of adj.keys()) {
    if (seen.has(start)) continue
    const comp = new Set([start])
    const stack = [start]
    while (stack.length)
      for (const e of adj.get(stack.pop()))
        if (!comp.has(e.to)) {
          comp.add(e.to)
          stack.push(e.to)
        }
    comp.forEach((n) => seen.add(n))
    if (comp.size > best.size) best = comp
  }
  return best
})()
function shortest(from, to) {
  const dist = new Map([[from, 0]])
  const prev = new Map()
  const open = new Set([from])
  while (open.size) {
    let u = -1
    for (const n of open) if (u < 0 || dist.get(n) < dist.get(u)) u = n
    open.delete(u)
    if (u === to) break
    for (const e of adj.get(u) ?? []) {
      const nd = dist.get(u) + e.w
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd)
        prev.set(e.to, { from: u, nodes: e.nodes })
        open.add(e.to)
      }
    }
  }
  const out = []
  for (let n = to; n !== from; n = prev.get(n).from) out.unshift(...prev.get(n).nodes.slice(1))
  return [from, ...out]
}
// Corners, in order: from 7th Avenue and Union, a loop of the blocks either side of 7th Avenue.
const CORNERS = [
  ['7th Avenue', 'Union Street'],
  ['7th Avenue', 'President Street'],
  ['8th Avenue', 'President Street'],
  ['8th Avenue', 'Carroll Street'],
  ['7th Avenue', 'Carroll Street'],
  ['7th Avenue', 'Garfield Place'],
]
const namesAt = new Map()
for (const s of ds.segments.filter(Boolean))
  for (const n of [s.nodes[0], s.nodes[s.nodes.length - 1]]) {
    if (!namesAt.has(n)) namesAt.set(n, new Set())
    namesAt.get(n).add(s.name)
  }
const corner = ([a, b]) => {
  const hit = [...namesAt].find(([n, set]) => main.has(n) && set.has(a) && set.has(b))
  if (!hit) throw new Error(`No corner at ${a} and ${b}`)
  return hit[0]
}
const ids = CORNERS.map(corner)
let routeNodes = [ids[0]]
for (let i = 1; i < ids.length; i++) routeNodes = routeNodes.concat(shortest(ids[i - 1], ids[i]).slice(1))

// Framed wide and short like a page cover: the route centered across, in the top half, since the bottom fades out.
const W = 750
const H = 300
const lngs = routeNodes.map((i) => ds.nodes[i][0])
const lats = routeNodes.map((i) => ds.nodes[i][1])
const CENTER = [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]
const ROUTE_Y = 0.4
const LAT = (CENTER[1] * Math.PI) / 180
const mx = 111320 * Math.cos(LAT)
const my = 110540
// Scaled so the whole route fits in the middle of the width and the top half of the height.
const M_PER_PX = Math.max(
  ((Math.max(...lngs) - Math.min(...lngs)) * mx) / (W * 0.5),
  ((Math.max(...lats) - Math.min(...lats)) * my) / (H * 0.6),
)
const px = ([lng, lat]) => [
  W / 2 + ((lng - CENTER[0]) * mx) / M_PER_PX,
  H * ROUTE_Y - ((lat - CENTER[1]) * my) / M_PER_PX,
]
const inView = ([x, y]) => x > -20 && x < W + 20 && y > -20 && y < H + 20
const f1 = (n) => Math.round(n)

const pts = (seg) => seg.nodes.map((i) => px(ds.nodes[i]))
const path = (p) => 'M' + p.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')
const visible = ds.segments.filter((s) => pts(s).some(inView))
const streets = visible.map((s) => path(pts(s))).join('')
const byId = new Map(ds.segments.map((s) => [s.id, s]))

// Faces along the route in green, the blocks it passes; elsewhere, red where the sweep is Monday or Tuesday.
const onRoute = new Set(routeNodes)
const green = []
const red = []
for (const f of ds.blockFaces) {
  const s = byId.get(f.segment)
  if (!s || f.disqualified || !pts(s).some(inView)) continue
  const p = trim(offset(pts(s), f.side === 'L' ? 6.5 : -6.5), 7)
  if (!p) continue
  const days = f.rules.filter((r) => r.kind === 'cleaning').flatMap((r) => r.days)
  if (s.nodes.every((n) => onRoute.has(n))) green.push(path(p))
  else if (days.some((d) => d === 1 || d === 2)) red.push(path(p))
}
const route = path(routeNodes.map((i) => px(ds.nodes[i])))
const car = px(ds.nodes[routeNodes[0]])

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" fill="none" stroke-linecap="round" stroke-linejoin="round">
<rect width="${W}" height="${H}" fill="#0f1319" stroke="none"/>
<path d="${streets}" stroke="#20242b" stroke-width="10"/>
<path d="${green.join('')}" stroke="#50C88B" stroke-width="3"/>
<path d="${red.join('')}" stroke="#EC6359" stroke-width="3" stroke-dasharray="5 5" opacity=".7" stroke-linecap="butt"/>
<path d="${route}" stroke="#080d12" stroke-width="9"/>
<path d="${route}" stroke="#FFD60A" stroke-width="5"/>
<circle cx="${f1(car[0])}" cy="${f1(car[1])}" r="8" fill="#FFD60A" stroke="#080d12" stroke-width="3"/>
</svg>
`
writeFileSync('src/ui/brand/welcome-map.svg', svg)
console.log(
  `welcome-map.svg: ${visible.length} streets, ${green.length + red.length} faces, ${(svg.length / 1024).toFixed(1)} KB`,
)
