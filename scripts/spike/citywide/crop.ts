// node crop.ts <in.json> <out.json> <lng,lat> <radiusKm>  -> dataset with every segment touching the disc, renumbered.
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const [inp, out, c, rk] = process.argv.slice(2)
const [clng, clat] = c.split(',').map(Number)
const R = Number(rk) * 1000
const ds = JSON.parse(readFileSync(inp, 'utf8'))
const KX = 111320 * Math.cos((clat * Math.PI) / 180), KY = 110540
const near = (p: number[]) => Math.hypot((p[0] - clng) * KX, (p[1] - clat) * KY) <= R
const segMap = new Map<number, number>(), nodeMap = new Map<number, number>()
const nodes: number[][] = [], segments: any[] = []
for (const sg of ds.segments) {
  if (!sg.nodes.some((n: number) => near(ds.nodes[n]))) continue
  const id = segments.length
  segMap.set(sg.id, id)
  const ns = sg.nodes.map((n: number) => {
    if (!nodeMap.has(n)) { nodeMap.set(n, nodes.length); nodes.push(ds.nodes[n]) }
    return nodeMap.get(n)
  })
  segments.push({ ...sg, id, nodes: ns })
}
const blockFaces = ds.blockFaces.filter((f: any) => segMap.has(f.segment)).map((f: any) => ({ ...f, segment: segMap.get(f.segment), id: `${segMap.get(f.segment)}${f.side}` }))
const json = JSON.stringify({ ...ds, nodes, segments, blockFaces })
writeFileSync(out, json)
console.log(`r=${rk} km: ${segments.length} segments, ${blockFaces.length} faces, ${(json.length / 1e6).toFixed(2)} MB, ${(gzipSync(json).length / 1e6).toFixed(2)} MB gz`)
