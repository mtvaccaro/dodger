import { readFileSync } from 'node:fs'
import { withHoles } from '../src/engine/tiles.ts'
import { describe, expect, it } from 'vitest'
import { crossStreets, dedupePlaces, matchCrossStreets, streetTokens, type Place } from '../src/engine/places.ts'
import type { Dataset } from '../src/engine/types.ts'
import { titleCase } from '../src/ui/geocode.ts'
import { gridDataset } from './fixture.ts'

describe('streetTokens', () => {
  it('spells out abbreviations and turns ordinals into numbers', () => {
    expect(streetTokens('Seventh Ave.')).toEqual(['7', 'avenue'])
    expect(streetTokens('7th Avenue')).toEqual(['7', 'avenue'])
    expect(streetTokens('Berkeley Pl')).toEqual(['berkeley', 'place'])
    expect(streetTokens('PPW')).toEqual(['prospect', 'park', 'west'])
  })
})

describe('matchCrossStreets on the grid', () => {
  const index = crossStreets(gridDataset())
  it('finds a crossing either way round', () => {
    expect(matchCrossStreets(index, 'a st & 1 ave')[0].title).toBe('A St & 1 Ave')
    expect(matchCrossStreets(index, '1st ave and b')[0].title).toBe('1 Ave & B St')
  })
  it('ignores a single street', () => {
    expect(matchCrossStreets(index, 'a st')).toEqual([])
  })
})

describe('matchCrossStreets on Park Slope', () => {
  const ds = withHoles(JSON.parse(readFileSync('public/data/parkslope.json', 'utf8')) as Dataset)
  const index = crossStreets(ds)
  it('reads the usual ways of writing a corner', () => {
    for (const q of ['7th ave & berkeley', 'berkeley pl and seventh avenue', 'berkeley at 7th', '7th av / berkeley pl'])
      expect(matchCrossStreets(index, q)[0]?.title, q).toMatch(
        /^(7th Avenue & Berkeley Place|Berkeley Place & 7th Avenue)$/,
      )
  })
  it('keeps a typed street type', () => {
    const top = matchCrossStreets(index, '7th st & 5th ave')[0]
    expect(top.title).toBe('7th Street & 5th Avenue')
  })
  it('puts the corner near the real one', () => {
    const [lng, lat] = matchCrossStreets(index, '5th ave & union')[0].at
    expect(lng).toBeCloseTo(-73.98, 1)
    expect(lat).toBeCloseTo(40.677, 2)
  })
})

describe('dedupePlaces', () => {
  const p = (id: string, title: string, at: [number, number], kind: Place['kind'] = 'address'): Place => ({
    id,
    title,
    subtitle: '',
    at,
    kind,
  })
  it('drops other spellings at the same point but keeps next-door addresses', () => {
    const out = dedupePlaces([
      p('a', '206 Berkeley Place', [-73.97395, 40.67447]),
      p('b', '206 Berkley Place', [-73.97395, 40.67447]),
      p('c', '208 Berkeley Place', [-73.97389, 40.67441]),
    ])
    expect(out.map((x) => x.id)).toEqual(['a', 'c'])
  })
})

it('titleCase', () => {
  expect(titleCase('206 BERKELEY PLACE')).toBe('206 Berkeley Place')
  expect(titleCase('7TH AVENUE')).toBe('7th Avenue')
  expect(titleCase("BARCLAY'S CENTER")).toBe("Barclay's Center")
})
