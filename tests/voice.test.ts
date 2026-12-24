import { describe, expect, it } from 'vitest'
import type { DriveStep } from '../src/engine/steps.ts'
import { nyInstant } from '../src/engine/time.ts'
import {
  blockText,
  markSaid,
  newVoiceMemory,
  nextLine,
  spokenStreet,
  spokenUntil,
  type VoiceInput,
} from '../src/engine/voice.ts'

// Monday Jan 25 2027, 11 AM in New York.
const NOW = nyInstant(2027, 1, 25, 11 * 60)
const THU_8 = nyInstant(2027, 1, 28, 8 * 60)

/** Drive down Union Street, turn left onto 5th Avenue at 300 m; the block to check starts at 400 m. */
function step(over: Partial<DriveStep> = {}): DriveStep {
  return {
    n: 1,
    edge: 3,
    stops: [{ faceId: 'f1' } as DriveStep['stops'][number]],
    look: 'both',
    via: ['Union Street', '5th Avenue'],
    turns: [null, 'left'],
    viaM: [0, 300],
    blockM: 400,
    fromM: 0,
    toM: 500,
    nextTicket: THU_8,
    runwayHours: 69,
    walkMinutes: 4,
    sides: [{ faceId: 'f1', side: 'right', score: 90 }],
    score: 90,
    curbs: [
      { side: 'left', faceId: null, state: 'cant', why: 'oncoming' },
      { side: 'right', faceId: 'f1', state: 'best', score: 90, until: THU_8 },
    ],
    ...over,
  }
}

function input(over: Partial<VoiceInput> = {}): VoiceInput {
  return {
    routeId: 1,
    steps: [step()],
    at: 0,
    progressM: 0,
    offRoute: false,
    rerouting: false,
    ended: false,
    camera: null,
    now: NOW,
    ...over,
  }
}

describe('nextLine', () => {
  it('says nothing until you are on the route', () => {
    expect(nextLine(input({ progressM: null }), newVoiceMemory())).toBeNull()
  })

  it('says the next turn shortly before the corner, never far ahead or at it', () => {
    const mem = newVoiceMemory()
    expect(nextLine(input({ progressM: 100 }), mem)).toBeNull()
    expect(nextLine(input({ progressM: 200 }), mem)?.text).toBe('Turn left onto 5th Avenue.')
    expect(nextLine(input({ progressM: 295 }), mem)?.kind).not.toBe('turn')
  })

  it('never says the same line twice', () => {
    const mem = newVoiceMemory()
    const l = nextLine(input({ progressM: 200 }), mem)!
    markSaid(mem, l, NOW)
    expect(nextLine(input({ progressM: 210 }), mem)).toBeNull()
  })

  it("doesn't repeat a turn after a reroute right away, but says it on a later route", () => {
    const mem = newVoiceMemory()
    markSaid(mem, nextLine(input({ progressM: 200 }), mem)!, NOW)
    expect(nextLine(input({ routeId: 2, progressM: 200 }), mem)).toBeNull()
    const later = new Date(NOW.getTime() + 5 * 60_000)
    expect(nextLine(input({ routeId: 3, progressM: 200, now: later }), mem)?.kind).toBe('turn')
  })

  it('puts the next turn ahead of a camera and the block ahead', () => {
    const v = input({
      progressM: 260,
      camera: { key: 's|1|speed', text: 'Suspected speed camera ahead. Drive safely.' },
    })
    const mem = newVoiceMemory()
    const first = nextLine(v, mem)!
    expect(first.kind).toBe('turn')
    markSaid(mem, first, NOW)
    const second = nextLine(v, mem)!
    expect(second.text).toBe('Suspected speed camera ahead. Drive safely.')
    markSaid(mem, second, NOW)
    expect(nextLine(v, mem)?.text).toBe('Next block on your right is good until Thursday at 8 AM.')
  })

  it('says the turn onto the next step before the step changes', () => {
    const s1 = step({ via: ['Union Street'], turns: [null], viaM: [0], blockM: 50, toM: 300 })
    const s2 = step({ n: 2, via: ['5th Avenue'], turns: ['right'], viaM: [300], blockM: 320, fromM: 300, toM: 500 })
    expect(nextLine(input({ steps: [s1, s2], progressM: 220 }), newVoiceMemory())?.text).toBe(
      'Turn right onto 5th Avenue.',
    )
  })

  it('leaves straight on out', () => {
    const s = step({ turns: [null, 'straight'] })
    expect(nextLine(input({ steps: [s], progressM: 200 }), newVoiceMemory())).toBeNull()
  })

  it('off the route, says only the reroute, once per route', () => {
    const mem = newVoiceMemory()
    const v = input({ progressM: 200, offRoute: true, camera: { key: 'k', text: 'cam' } })
    expect(nextLine(v, mem)).toBeNull()
    const l = nextLine({ ...v, rerouting: true }, mem)!
    expect(l.text).toBe('Off the route. Finding a new way.')
    markSaid(mem, l, NOW)
    expect(nextLine({ ...v, rerouting: true }, mem)).toBeNull()
  })

  it('says the end of the route', () => {
    expect(nextLine(input({ progressM: 500, ended: true }), newVoiceMemory())?.text).toBe(
      'End of the route. Keep looking, or end the drive.',
    )
  })
})

describe('blockText', () => {
  it('names both sides when both are about as good', () => {
    const curbs = [
      { side: 'left', faceId: 'a', state: 'best', score: 90, until: THU_8 },
      { side: 'right', faceId: 'b', state: 'look', score: 88, until: THU_8 },
    ] as DriveStep['curbs']
    expect(blockText(curbs, NOW)).toBe('Next block is good on both sides until Thursday at 8 AM.')
  })

  it('says a side with no sweep in the next 45 days, or none at all', () => {
    const curbs = [
      { side: 'left', faceId: null, state: 'cant', why: 'oncoming' },
      { side: 'right', faceId: 'b', state: 'best', score: 99, until: null },
    ] as DriveStep['curbs']
    expect(blockText(curbs, NOW)).toBe('Next block on your right has no sweep for 45 days.')
    expect(blockText(curbs, NOW, (id) => id === 'b')).toBe('Next block on your right has no sweeping.')
  })

  it('says nothing for a block with nothing to look for', () => {
    const curbs = [
      { side: 'left', faceId: null, state: 'cant', why: 'oncoming' },
      { side: 'right', faceId: 'b', state: 'worse', score: 40, until: THU_8 },
    ] as DriveStep['curbs']
    expect(blockText(curbs, NOW)).toBeNull()
  })
})

describe('spokenUntil', () => {
  it('says times the way a person would', () => {
    expect(spokenUntil(nyInstant(2027, 1, 25, 23 * 60 + 30), NOW)).toBe('until 11:30 PM')
    expect(spokenUntil(nyInstant(2027, 1, 26, 8 * 60), NOW)).toBe('until 8 AM tomorrow')
    expect(spokenUntil(THU_8, NOW)).toBe('until Thursday at 8 AM')
    expect(spokenUntil(nyInstant(2027, 2, 9, 8 * 60), NOW)).toBe('until February 9')
    expect(spokenUntil(nyInstant(2027, 1, 26, 0), NOW)).toBe('until 12 AM tomorrow')
  })
})

it('drops notes in brackets from street names', () => {
  expect(spokenStreet('Atlantic Avenue (surface)')).toBe('Atlantic Avenue')
})
