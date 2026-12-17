import { describe, expect, it } from 'vitest'
import { normName } from '../scripts/build-data/compile.ts'

describe('normName', () => {
  it('matches DOT and OSM spellings of the same street', () => {
    expect(normName('5 AVENUE')).toBe(normName('5th Avenue'))
    expect(normName('ST JOHNS PLACE')).toBe(normName('Saint Johns Place'))
    expect(normName("Saint John's Place")).toBe(normName('ST JOHNS PLACE'))
    expect(normName('PROSPECT PARK WEST')).toBe(normName('Prospect Park West'))
    expect(normName('1 STREET')).toBe(normName('1st Street'))
    expect(normName('1 STREET')).not.toBe(normName('1st Place'))
  })
})
