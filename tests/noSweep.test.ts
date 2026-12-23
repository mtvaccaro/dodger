import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { markNoSweepAreas } from '../src/engine/noSweep.ts'
import { parseSign } from '../src/engine/signs.ts'
import type { Dataset, Rule } from '../src/engine/types.ts'
import { addTiles, emptyDataset, tileKeysNear, type Coverage, type Tile } from '../src/engine/tiles.ts'
import { gridDataset } from './fixture.ts'

const cleaning = (() => {
  const r = parseSign('NO PARKING (SANITATION BROOM SYMBOL) MONDAY 9AM-10:30AM')
  if (r.status !== 'rules') throw new Error('sign')
  return r.rules
})()

function noData(ds: Dataset, ids: string[]) {
  for (const id of ids) {
    const f = ds.blockFaces.find((b) => b.id === id)!
    f.rules = []
    f.disqualified = 'noData'
    f.signCount = 0
  }
}

describe('markNoSweepAreas', () => {
  it('treats unsigned sides in an area with no sweeping as unswept', () => {
    const ds = gridDataset({ rules: {} as Record<string, Rule[]> })
    for (const f of ds.blockFaces) f.rules = []
    noData(ds, ['4L', '4R'])
    markNoSweepAreas(ds)
    for (const id of ['4L', '4R']) {
      const f = ds.blockFaces.find((b) => b.id === id)!
      expect(f.disqualified).toBe(null)
      expect(f.noSweep).toBe(true)
    }
  })

  it('keeps a lone unsigned side among swept blocks as no rules on file, and undoes a mark when sweeping shows up', () => {
    const rules: Record<string, Rule[]> = {}
    for (let s = 0; s < 12; s++) rules[`${s}L`] = rules[`${s}R`] = cleaning
    const ds = gridDataset({ rules })
    noData(ds, ['4L'])
    markNoSweepAreas(ds)
    const f = ds.blockFaces.find((b) => b.id === '4L')!
    expect(f.disqualified).toBe('noData')
    expect(f.noSweep).toBeUndefined()

    // Marked earlier with less loaded around it, then the swept blocks come in: back to no rules on file.
    f.disqualified = null
    f.noSweep = true
    markNoSweepAreas(ds)
    expect(f.disqualified).toBe('noData')
  })

  it('leaves Park Slope, which is swept nearly everywhere, almost as it was', () => {
    // Park Slope: the tiles within 1.5 km of 7th Ave and 9th St.
    const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'))
    const cov: Coverage = read('coverage.json')
    const keys = new Set(tileKeysNear([[-73.9772, 40.6728]], 1500))
    const ds = emptyDataset(cov)
    addTiles(ds, cov.tiles.filter((t) => keys.has(t.key)).map((t): Tile => read(`tiles/${t.file}`)))
    const before = ds.blockFaces.filter((f: { disqualified: string | null }) => f.disqualified === 'noData').length
    markNoSweepAreas(ds)
    const marked = ds.blockFaces.filter((f) => f.noSweep).length
    expect(marked).toBeLessThan(before * 0.2)
  })
})
