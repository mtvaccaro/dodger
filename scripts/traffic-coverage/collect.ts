// Traffic coverage test (DODGER-55), step 1: fetch live traffic tiles over Brooklyn on a schedule.
//
//   node scripts/traffic-coverage/collect.ts inspect <provider>            one Park Slope tile: layers and properties
//   node scripts/traffic-coverage/collect.ts plan <provider>               tile counts and monthly quota use, no requests
//   node scripts/traffic-coverage/collect.ts run <provider> [--every 15] [--hours 168] [--zoom 15] [--sample-zoom 16] [--sample-every 12]
//
// --sample-zoom fetches the sample neighborhoods (common.ts SAMPLE_BOXES) at a higher zoom every --sample-every rounds.
// It is off unless set: run `inspect` at zoom 15 and 16 first, and only add it if residential streets appear only at 16.
//
// provider: mapbox (MAPBOX_TOKEN), tomtom (TOMTOM_KEY), or dryrun (public road tiles, no key).
// Each round is saved as one gzipped JSON file under data/raw/traffic-coverage/rounds/<provider>/ (gitignored).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { DATA_DIR, PROVIDERS, SAMPLE_BOXES, areaTiles, boxTiles, lngLatToTile, type Provider } from './common.ts'
import { decodeTile } from './mvt.ts'

const [cmd, providerName = 'dryrun', ...rest] = process.argv.slice(2)
const opt = (name: string, dflt: number) => {
  const i = rest.indexOf(`--${name}`)
  return i >= 0 ? Number(rest[i + 1]) : dflt
}

if (!PROVIDERS[providerName]) throw new Error(`provider must be one of ${Object.keys(PROVIDERS).join(', ')}`)
const provider: Provider = PROVIDERS[providerName]()
await provider.init?.()
const zoom = Math.min(opt('zoom', 15), provider.maxZoom)
const sampleZoom = Math.min(opt('sample-zoom', zoom), provider.maxZoom)
const sampleEvery = opt('sample-every', 12)
const FREE_MONTHLY = 200_000

/** Strips the key from a URL before it is logged. */
const safe = (url: string) => url.replace(/(access_token|key)=[^&]+/, '$1=…')

async function fetchTile(z: number, x: number, y: number): Promise<Uint8Array | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const url = provider.url(z, x, y)
    try {
      const res = await fetch(url)
      if (res.status === 404 || res.status === 204) return new Uint8Array()
      if (res.status === 401 || res.status === 403)
        throw new Error(`${safe(url)}: HTTP ${res.status} (check the token)`)
      if (!res.ok) throw new Error(`${safe(url)}: HTTP ${res.status}`)
      return new Uint8Array(await res.arrayBuffer())
    } catch (err) {
      if (String(err).includes('check the token')) throw err
      if (attempt === 2) {
        console.warn(String(err))
        return null
      }
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)))
    }
  }
  return null
}

async function pool<T>(items: T[], n: number, f: (t: T) => Promise<void>) {
  let i = 0
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) await f(items[i++])
    }),
  )
}

type T3 = [number, number, number]
async function roundTiles(): Promise<{ main: T3[]; extra: T3[] }> {
  const main = (await areaTiles(zoom)).map(([x, y]) => [zoom, x, y] as T3)
  if (sampleZoom <= zoom) return { main, extra: [] }
  const extra = Object.values(SAMPLE_BOXES).flatMap((b) =>
    boxTiles(b, sampleZoom).map(([x, y]) => [sampleZoom, x, y] as T3),
  )
  return { main, extra }
}

if (cmd === 'inspect') {
  const [x, y] = lngLatToTile(-73.977, 40.674, zoom).map(Math.floor) // Park Slope, 7th Ave & Union St
  const buf = await fetchTile(zoom, x, y)
  if (!buf) throw new Error('tile fetch failed')
  const feats = decodeTile(buf)
  const byLayer = new Map<string, { n: number; props: Map<string, Set<string>> }>()
  for (const f of feats) {
    const l = byLayer.get(f.layer) ?? { n: 0, props: new Map() }
    l.n++
    for (const [k, v] of Object.entries(f.props)) {
      const s = l.props.get(k) ?? new Set()
      if (s.size < 8) s.add(String(v))
      l.props.set(k, s)
    }
    byLayer.set(f.layer, l)
  }
  console.log(`${provider.name} z${zoom}/${x}/${y}: ${buf.length} bytes, ${feats.length} features`)
  for (const [name, l] of byLayer) {
    console.log(`  layer ${name}: ${l.n} features`)
    for (const [k, s] of l.props) console.log(`    ${k}: ${[...s].join(', ')}`)
  }
  const levels = feats.map((f) => provider.level(f)).filter((v) => v !== null)
  console.log(
    `  mapped to levels: ${levels.length} features`,
    levels.reduce((m, v) => ({ ...m, [v!]: (m[v!] ?? 0) + 1 }), {} as Record<number, number>),
  )
} else if (cmd === 'plan') {
  const { main, extra } = await roundTiles()
  const every = opt('every', 15)
  const hours = opt('hours', 168)
  const rounds = Math.ceil((hours * 60) / every)
  const total = main.length * rounds + extra.length * Math.ceil(rounds / sampleEvery)
  console.log(
    `${main.length} z${zoom} Brooklyn tiles a round, ${rounds} rounds` +
      (extra.length ? `, plus ${extra.length} z${sampleZoom} sample tiles every ${sampleEvery} rounds` : ''),
  )
  console.log(
    `${total} tile requests in all (${total <= FREE_MONTHLY ? 'inside' : 'OVER'} a 200,000 free monthly allowance)`,
  )
} else if (cmd === 'run') {
  const every = opt('every', 15)
  const hours = opt('hours', 168)
  const end = Date.now() + hours * 3600_000
  const { main, extra } = await roundTiles()
  const dir = join(DATA_DIR, 'rounds', provider.name)
  mkdirSync(dir, { recursive: true })
  console.log(`${provider.name}: ${main.length} tiles every ${every} min until ${new Date(end).toISOString()}`)
  let roundNo = 0
  while (Date.now() < end) {
    const tiles = roundNo++ % sampleEvery === 0 ? [...main, ...extra] : main
    const started = Date.now()
    const at = new Date(started).toISOString()
    const out: Record<string, (number[] | string)[][]> = {}
    let failed = 0
    await pool(tiles, 8, async ([z, x, y]) => {
      const buf = await fetchTile(z, x, y)
      if (!buf) {
        failed++
        return
      }
      const rows: (number[] | string)[][] = []
      for (const f of decodeTile(buf)) {
        const level = provider.level(f)
        if (level === null) continue
        // [level, extent, ...lines as flat tile-coordinate arrays]
        rows.push([[level, f.extent], ...f.lines.map((l) => l.flat())])
      }
      out[`${z}/${x}/${y}`] = rows
    })
    writeFileSync(
      join(dir, `${at.replace(/[:.]/g, '-')}.json.gz`),
      gzipSync(JSON.stringify({ at, provider: provider.name, tiles: out, failed })),
    )
    console.log(
      `${at} saved ${Object.keys(out).length} tiles, ${failed} failed, ${((Date.now() - started) / 1000).toFixed(0)}s`,
    )
    const wait = started + every * 60_000 - Date.now()
    if (wait > 0 && Date.now() + wait < end) await new Promise((r) => setTimeout(r, wait))
    else if (Date.now() + Math.max(wait, 0) >= end) break
  }
} else {
  console.log(
    'usage: collect.ts inspect|plan|run <mapbox|tomtom|dryrun> [--every 15] [--hours 168] [--zoom 15] [--sample-zoom 16]',
  )
}
