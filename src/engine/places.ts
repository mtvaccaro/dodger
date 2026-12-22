import { haversineMeters, type LngLat } from './geo.ts'
import type { Dataset } from './types.ts'

/** Something a search can land on: an address, a named place, or two cross streets. */
export type Place = {
  id: string
  title: string
  subtitle: string
  at: LngLat
  kind: 'address' | 'place' | 'cross'
}

export type Bounds = { minLng: number; minLat: number; maxLng: number; maxLat: number }

/** The dataset's boundary box, grown by `padM` meters on every side. */
export function datasetBounds(ds: Dataset, padM = 0): Bounds {
  const lngs = ds.boundary.map((p) => p[0])
  const lats = ds.boundary.map((p) => p[1])
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
  const dLat = padM / 110_540
  const dLng = padM / (111_320 * Math.cos((lat0 * Math.PI) / 180))
  return {
    minLng: Math.min(...lngs) - dLng,
    minLat: Math.min(...lats) - dLat,
    maxLng: Math.max(...lngs) + dLng,
    maxLat: Math.max(...lats) + dLat,
  }
}

export function inBounds(b: Bounds, p: LngLat): boolean {
  return p[0] >= b.minLng && p[0] <= b.maxLng && p[1] >= b.minLat && p[1] <= b.maxLat
}

const ABBREV: Record<string, string> = {
  av: 'avenue',
  ave: 'avenue',
  avn: 'avenue',
  st: 'street',
  str: 'street',
  pl: 'place',
  plz: 'plaza',
  pkwy: 'parkway',
  pky: 'parkway',
  rd: 'road',
  dr: 'drive',
  sq: 'square',
  blvd: 'boulevard',
  ter: 'terrace',
  e: 'east',
  w: 'west',
  n: 'north',
  s: 'south',
  ppw: 'prospect park west',
  gap: 'grand army plaza',
}
const ORDINAL_WORDS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
  'sixteenth',
  'seventeenth',
  'eighteenth',
  'nineteenth',
  'twentieth',
]
/** Street-type words: when typed, they have to match, so "7th st" never lands on 7th Avenue. */
const TYPES = new Set([
  'avenue',
  'street',
  'place',
  'plaza',
  'parkway',
  'road',
  'drive',
  'square',
  'boulevard',
  'terrace',
])

/** Lowercase words with abbreviations spelled out and ordinals as digits: "Seventh Ave." → ["7", "avenue"]. */
export function streetTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/['’.]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((w) => (ABBREV[w] ?? w).split(' '))
    .map((w) => {
      const i = ORDINAL_WORDS.indexOf(w)
      if (i >= 0) return String(i + 1)
      const m = /^(\d+)(st|nd|rd|th)$/.exec(w)
      return m ? m[1] : w
    })
}

/**
 * How well what was typed names a street: 0 for no match, higher for better. Every typed word has to start a word of
 * the name (numbers match whole), and a typed street type has to be the name's.
 */
export function streetScore(typed: string[], name: string[]): number {
  if (!typed.length) return 0
  let score = 0
  for (const t of typed) {
    if (TYPES.has(t)) {
      if (!name.includes(t)) return 0
      score += 1
      continue
    }
    const numeric = /^\d+$/.test(t)
    const hit = name.find((n) => (numeric ? n === t : n.startsWith(t)))
    if (!hit) return 0
    score += hit === t ? 2 : 1
  }
  // A name that is mostly what was typed beats a long one that merely contains it.
  return score + typed.length / name.length
}

type Crossing = { a: string; b: string; at: LngLat; ta: string[]; tb: string[] }

/** Every pair of named drivable streets that meet, once per pair. */
export function crossStreets(ds: Dataset): Crossing[] {
  const atNode = new Map<number, Set<string>>()
  for (const s of ds.segments) {
    if (!s || s.oneway === null || !s.name) continue
    for (const n of [s.nodes[0], s.nodes[s.nodes.length - 1]]) {
      let set = atNode.get(n)
      if (!set) atNode.set(n, (set = new Set()))
      set.add(s.name)
    }
  }
  const seen = new Set<string>()
  const out: Crossing[] = []
  for (const [node, names] of atNode) {
    const list = [...names].sort()
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const key = `${list[i]}|${list[j]}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ a: list[i], b: list[j], at: ds.nodes[node], ta: streetTokens(list[i]), tb: streetTokens(list[j]) })
      }
  }
  return out
}

/** "7th ave & berkeley", "berkeley pl and 7th", "union at 5th", "5th/union". */
const SPLIT = /\s*(?:&|\/|@|\+|\band\b|\bat\b|\bx\b)\s*/i

/** Cross streets that match a typed "A & B", best first. Empty when the query isn't two streets. */
export function matchCrossStreets(index: Crossing[], query: string, limit = 4): Place[] {
  const parts = query.split(SPLIT).filter((p) => p.trim())
  if (parts.length !== 2) return []
  const [qa, qb] = parts.map(streetTokens)
  const hits: { c: Crossing; score: number; flip: boolean }[] = []
  for (const c of index) {
    const straight = Math.min(streetScore(qa, c.ta), streetScore(qb, c.tb))
    const flipped = Math.min(streetScore(qa, c.tb), streetScore(qb, c.ta))
    const score = Math.max(straight, flipped)
    if (score > 0) hits.push({ c, score, flip: flipped > straight })
  }
  hits.sort((x, y) => y.score - x.score)
  return hits.slice(0, limit).map(({ c, flip }) => {
    const [first, second] = flip ? [c.b, c.a] : [c.a, c.b]
    return { id: `x:${c.a}|${c.b}`, title: `${first} & ${second}`, subtitle: 'Cross streets', at: c.at, kind: 'cross' }
  })
}

/**
 * Drop repeats: the same title, or the same kind at the same point (the city lists one building under several
 * spellings). The first of each wins, so pass the list best first.
 */
export function dedupePlaces(list: Place[], m = 3): Place[] {
  const out: Place[] = []
  for (const p of list) {
    const repeat = out.some(
      (q) => q.title.toLowerCase() === p.title.toLowerCase() || (q.kind === p.kind && haversineMeters(q.at, p.at) < m),
    )
    if (!repeat) out.push(p)
  }
  return out
}
