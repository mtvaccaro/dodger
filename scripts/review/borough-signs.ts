// Runs the app's sign parser over every distinct current DOT sign text in each borough (NYC Open Data nfid-uabd)
// and reports how many signs it reads, ignores or can't read, how often broom signs repeat, and the most common
// unparsed texts. Needs network, no key. Writes borough-signs.json in the current folder.
//   node scripts/review/borough-signs.ts [Brooklyn Queens ...]
import { writeFileSync } from 'node:fs'
import { parseSign } from '../../src/engine/signs.ts'

const B = 'https://data.cityofnewyork.us/resource/nfid-uabd.json'
const all = ['Brooklyn', 'Manhattan', 'Queens', 'Bronx', 'Staten Island']
const boros = process.argv.length > 2 ? process.argv.slice(2) : all
const out: Record<string, unknown> = {}
for (const boro of boros) {
  const q = new URLSearchParams({
    $select: 'sign_description, count(*) as n',
    $where: `borough='${boro}' AND record_type='Current'`,
    $group: 'sign_description',
    $limit: '50000',
  })
  const rows = (await (await fetch(`${B}?${q}`)).json()) as { sign_description?: string; n: string }[]
  let total = 0, ignored = 0, unparsed = 0, broom = 0
  const cleanDays: Record<string, number> = {}
  const unp: [string, number][] = []
  for (const r of rows) {
    const n = Number(r.n)
    total += n
    const p = parseSign(r.sign_description)
    if (p.status === 'ignored') { ignored += n; continue }
    if (p.status === 'unparsed') { unparsed += n; unp.push([r.sign_description ?? '(blank)', n]); continue }
    const c = p.rules.filter((x) => x.kind === 'cleaning')
    if (c.length) {
      broom += n
      const days = new Set(c.flatMap((x) => x.days)).size
      cleanDays[days] = (cleanDays[days] ?? 0) + n
    }
  }
  unp.sort((a, b) => b[1] - a[1])
  out[boro] = { total, distinct: rows.length, ignored, unparsed, broom, cleanDays, topUnparsed: unp.slice(0, 25) }
  console.log(`\n== ${boro}: ${total} signs, ${rows.length} distinct texts; ignored ${ignored}; unparsed ${unparsed} (${((unparsed / total) * 100).toFixed(1)}%); broom ${broom}`)
  console.log('broom signs by days a week', JSON.stringify(cleanDays))
  for (const [t, n] of unp.slice(0, 12)) console.log(`  x${n} ${t}`)
}
writeFileSync('borough-signs.json', JSON.stringify(out, null, 1))
