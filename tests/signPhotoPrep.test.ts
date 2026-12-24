import { describe, expect, it } from 'vitest'
import type { BlockFace } from '../src/engine/types.ts'
import { fitSize, rulesShown } from '../src/ui/signPhotoPrep.ts'

describe('sign photo before upload', () => {
  it('fits the longest side in 1600 px and never scales up', () => {
    expect(fitSize(4032, 3024)).toEqual({ w: 1600, h: 1200 })
    expect(fitSize(3024, 4032)).toEqual({ w: 1200, h: 1600 })
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 })
  })

  it('sends the rules as the app showed them', () => {
    const face = {
      disqualified: null,
      rules: [{ kind: 'cleaning', anytime: false, days: [1, 4], start: 540, end: 630 }],
    } as unknown as BlockFace
    expect(rulesShown(face)).toMatch(/Mon/)
    expect(rulesShown({ ...face, disqualified: 'noData', rules: [] })).toBe('No rules on file')
  })
})
