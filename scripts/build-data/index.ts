import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { compile } from './compile.ts'
import { OUT_FILE } from './config.ts'
import { fetchAll } from './fetch.ts'

const refresh = process.argv.includes('--refresh')
const raw = await fetchAll(refresh)
console.log(
  `raw: signs ${raw.signs.length}, hydrants ${raw.hydrants.length}, pluto ${raw.pluto.length}, citibike ${raw.citibike.length}, osm ${raw.osm.length}`,
)

const { dataset, stats } = compile(raw)
const json = JSON.stringify(dataset)
writeFileSync(fileURLToPath(OUT_FILE), json)

const faces = dataset.blockFaces
const count = (f: (b: (typeof faces)[number]) => boolean) => faces.filter(f).length
const reasons: Record<string, number> = {}
for (const b of faces) if (b.disqualified) reasons[b.disqualified] = (reasons[b.disqualified] ?? 0) + 1

console.log(`signs in boundary ${stats.signsInside}, snapped ${stats.signsSnapped}, unparsed ${stats.signsUnparsed}`)
console.log(`segments ${dataset.segments.length}, nodes ${dataset.nodes.length}`)
console.log(
  `block-faces ${faces.length}, viable ${count((b) => !b.disqualified)}, disqualified ${JSON.stringify(reasons)}`,
)
console.log(`hydrants matched ${faces.reduce((n, b) => n + b.hydrants, 0)}`)
for (const [text, n] of stats.unparsed) console.log(`  unparsed x${n}: ${text}`)
console.log(
  `wrote ${OUT_FILE.pathname}: ${(json.length / 1024).toFixed(0)} KB, ${(gzipSync(json).length / 1024).toFixed(0)} KB gzipped`,
)
