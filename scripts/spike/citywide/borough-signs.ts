import { parseSign } from '../../../src/engine/signs.ts'
import { writeFileSync } from 'node:fs'
const B = 'https://data.cityofnewyork.us/resource/nfid-uabd.json'
const boros = ['Brooklyn', 'Manhattan', 'Queens', 'Bronx', 'Staten Island']
const out: Record<string, unknown> = {}
for (const boro of boros) {
  const q = new URLSearchParams({
    $select: 'sign_description, count(*) as n',
    $where: `borough='${boro}' AND record_type='Current'`,
    $group: 'sign_description',
    $limit: '50000',
  })
  const rows = (await (await fetch(`${B}?${q}`)).json()) as { sign_description?: string; n: string }[]
  let total = 0, ignored = 0, unparsed = 0
  const kinds: Record<string, number> = {}
  const cleanDays: Record<string, number> = {}
  const cleanWin: Record<string, number> = {}
  const unp: [string, number][] = []
  for (const r of rows) {
    const n = Number(r.n)
    total += n
    const p = parseSign(r.sign_description)
    if (p.status === 'ignored') { ignored += n; continue }
    if (p.status === 'unparsed') { unparsed += n; unp.push([r.sign_description ?? '(blank)', n]); continue }
    for (const rule of p.rules) kinds[rule.kind] = (kinds[rule.kind] ?? 0) + n
    const c = p.rules.filter((x) => x.kind === 'cleaning')
    if (c.length) {
      const days = new Set(c.flatMap((x) => x.days)).size
      cleanDays[days] = (cleanDays[days] ?? 0) + n
      for (const x of c) {
        const len = ((x.end - x.start + 1440) % 1440) / 60
        const key = `${String(Math.floor(x.start / 60)).padStart(2, '0')}:${String(x.start % 60).padStart(2, '0')} ${len}h`
        cleanWin[key] = (cleanWin[key] ?? 0) + n
      }
    }
  }
  unp.sort((a, b) => b[1] - a[1])
  const top = (o: Record<string, number>, k = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k)
  out[boro] = { total, distinct: rows.length, ignored, unparsed, kinds, cleanDays, cleanWin: top(cleanWin), topUnparsed: unp.slice(0, 15) }
  console.log(`\n== ${boro}: ${total} signs, ${rows.length} distinct texts; ignored ${ignored}; unparsed ${unparsed} (${((unparsed / total) * 100).toFixed(1)}%)`)
  console.log('kinds', JSON.stringify(kinds))
  console.log('cleaning signs by days/week', JSON.stringify(cleanDays))
  console.log('cleaning windows', JSON.stringify(top(cleanWin)))
  for (const [t, n] of unp.slice(0, 15)) console.log(`  x${n} ${t}`)
}
writeFileSync('borough-signs.json', JSON.stringify(out, null, 1))
