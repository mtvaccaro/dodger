import { describe, expect, it } from 'vitest'
import { followMoved, withMovedFaces } from '../src/ui/movedFaces.ts'

describe('moved block sides', () => {
  const moved = { '503L': '154226R', '154226R': '160001R', '9L': '10L' }
  it('follows a chain of rebuilds', () => {
    expect(followMoved('503L', moved)).toBe('160001R')
    expect(followMoved('77R', moved)).toBe('77R')
  })
  it('moves the car and history, and says when nothing moved', () => {
    const r = withMovedFaces({ faceId: '503L', n: 1 }, [{ faceId: '9L', n: 2 }, { faceId: '1R', n: 3 }], moved)
    expect(r?.car).toEqual({ faceId: '160001R', n: 1 })
    expect(r?.history.map((h) => h.faceId)).toEqual(['10L', '1R'])
    expect(withMovedFaces({ faceId: '1R' }, [], moved)).toBeNull()
  })
})
