import { describe, expect, it } from 'vitest'
import { cameraAhead, indexCameras, laneWindowAt, type CameraSite } from '../src/engine/cameras.ts'
import type { DrivenBlock } from '../src/engine/router.ts'
import { nyInstant } from '../src/engine/time.ts'

// Four blocks of 100 m in a row: segments 10, 11, 12, 13, the second driven against its nodes.
const PATH: DrivenBlock[] = [
  { seg: 10, dir: 1, startM: 0, m: 100 },
  { seg: 11, dir: -1, startM: 100, m: 100 },
  { seg: 12, dir: 1, startM: 200, m: 100 },
  { seg: 13, dir: 1, startM: 300, m: 100 },
]
const index = (...sites: CameraSite[]) => indexCameras([{ version: 1, key: '0_0', sites }])
// A Wednesday at 8 AM and at noon, New York time.
const MORNING = nyInstant(2027, 1, 27, 8 * 60)
const NOON = nyInstant(2027, 1, 27, 12 * 60)
const SUNDAY_MORNING = nyInstant(2027, 1, 31, 8 * 60)
const WEEKDAYS = 0b0111110

describe('cameraAhead', () => {
  it('says a speed camera on a block within reach, and keeps saying it while on the block', () => {
    const idx = index({ seg: 12, dir: 1, kind: 'speed' })
    expect(cameraAhead(PATH, idx, 0, NOON)).toBeNull()
    expect(cameraAhead(PATH, idx, 60, NOON)).toMatchObject({ distM: 140, block: 2 })
    expect(cameraAhead(PATH, idx, 250, NOON)).toMatchObject({ distM: 0 })
    expect(cameraAhead(PATH, idx, 300, NOON)).toBeNull()
  })

  it('places a red light camera at the corner the block runs into, and drops it past the corner', () => {
    const idx = index({ seg: 12, dir: 1, kind: 'redLight' })
    expect(cameraAhead(PATH, idx, 140, NOON)).toBeNull()
    expect(cameraAhead(PATH, idx, 160, NOON)).toMatchObject({ distM: 140 })
    expect(cameraAhead(PATH, idx, 299, NOON)).toMatchObject({ distM: 1 })
    expect(cameraAhead(PATH, idx, 301, NOON)).toBeNull()
  })

  it('only counts a camera watching the way the route drives the block', () => {
    expect(cameraAhead(PATH, index({ seg: 11, dir: 1, kind: 'speed' }), 50, NOON)).toBeNull()
    expect(cameraAhead(PATH, index({ seg: 11, dir: -1, kind: 'speed' }), 50, NOON)).toMatchObject({ distM: 50 })
    expect(cameraAhead(PATH, index({ seg: 11, dir: 0, kind: 'speed' }), 50, NOON)).toMatchObject({ distM: 50 })
  })

  it('picks the nearest of several', () => {
    const idx = index({ seg: 13, dir: 1, kind: 'speed' }, { seg: 12, dir: 1, kind: 'redLight' })
    expect(cameraAhead(PATH, idx, 200, NOON)?.site.kind).toBe('redLight')
    expect(cameraAhead(PATH, idx, 300, NOON)?.site.kind).toBe('speed')
  })

  it('says a bus lane only while it is in force', () => {
    const lane: CameraSite = { seg: 12, dir: 0, kind: 'busLane', hours: [[WEEKDAYS, 7 * 60, 10 * 60]] }
    const idx = index(lane)
    expect(cameraAhead(PATH, idx, 200, MORNING)).toMatchObject({ distM: 0, window: [WEEKDAYS, 420, 600] })
    expect(cameraAhead(PATH, idx, 200, NOON)).toBeNull()
    expect(cameraAhead(PATH, idx, 200, SUNDAY_MORNING)).toBeNull()
    expect(cameraAhead(PATH, index({ ...lane, hours: undefined }), 200, NOON)).toMatchObject({ window: 'always' })
  })

  it('says nothing without camera data', () => {
    expect(cameraAhead(PATH, new Map(), 0, NOON)).toBeNull()
  })
})

describe('laneWindowAt', () => {
  it('handles a window that runs past midnight on the day it started', () => {
    const late: [number, number, number][] = [[1 << 5, 22 * 60, 2 * 60]] // Friday 10 PM to 2 AM
    expect(laneWindowAt(late, nyInstant(2027, 1, 29, 23 * 60))).not.toBeNull() // Friday 11 PM
    expect(laneWindowAt(late, nyInstant(2027, 1, 30, 60))).not.toBeNull() // Saturday 1 AM
    expect(laneWindowAt(late, nyInstant(2027, 1, 30, 23 * 60))).toBeNull() // Saturday 11 PM
  })
})
