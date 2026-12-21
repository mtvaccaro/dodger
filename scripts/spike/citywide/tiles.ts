// Split a dataset into square tiles by segment midpoint; report tile sizes. node tiles.ts <in.json> <km>
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const [inp, km] = process.argv.slice(2)
const ds = JSON.parse(readFileSync(inp, 'utf8'))
const KX = 111320 * Math.cos((40.67 * Math.PI) / 180), KY = 110540, C = Number(km) * 1000
const tiles = new Map<string, number[]>()
for (const sg of ds.segments) {
  const a = ds.nodes[sg.nodes[0]], b = ds.nodes[sg.nodes.at(-1)]
  const k = `${Math.floor(((a[0] + b[0]) / 2) * KX / C)},${Math.floor(((a[1] + b[1]) / 2) * KY / C)}`
  tiles.set(k, [...(tiles.get(k) ?? []), sg.id])
}
const facesBySeg = new Map<number, any[]>()
for (const f of ds.blockFaces) facesBySeg.set(f.segment, [...(facesBySeg.get(f.segment) ?? []), f])
const sizes: number[] = []
for (const ids of tiles.values()) {
  // Tiles keep global ids and inline node coordinates so tiles merge without renumbering.
  const segs = ids.map((id) => ({ ...ds.segments[id], coords: ds.segments[id].nodes.map((n: number) => ds.nodes[n]) }))
  const json = JSON.stringify({ segments: segs, faces: ids.flatMap((id) => facesBySeg.get(id) ?? []) })
  sizes.push(gzipSync(json).length / 1024)
}
sizes.sort((a, b) => a - b)
const q = (p: number) => sizes[Math.floor(p * (sizes.length - 1))].toFixed(0)
console.log(`${km} km tiles: ${sizes.length}, gz KB median ${q(0.5)}, p90 ${q(0.9)}, max ${q(1)}, total ${(sizes.reduce((a, b) => a + b, 0) / 1024).toFixed(1)} MB`)
