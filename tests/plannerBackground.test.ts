import { describe, expect, it, vi } from 'vitest'

// DODGER-248: the morning routes are planned in the background after Save spot. The router plans one route at a time,
// so a background plan goes to it only while no route someone is waiting for on screen is being planned.

vi.mock('../src/ui/dataset.ts', () => ({ ensureArea: async () => ({ blockFaces: [] }) }))

/** What the fake router worker was sent, answered by the test. */
const sent: { id: number; start: number[] }[] = []
let reply: ((e: { data: unknown }) => void) | null = null
class FakeWorker {
  set onmessage(f: (e: { data: unknown }) => void) {
    reply = f
  }
  postMessage(m: { id: number; params: { start: number[] } }) {
    sent.push({ id: m.id, start: m.params.start })
  }
}
vi.stubGlobal('Worker', FakeWorker)

const answer = (id: number) => reply!({ data: { id, route: { stops: [], polyline: [], totalM: id } } })
const tick = () => new Promise((r) => setTimeout(r, 0))

// Through a variable, as in syncFixes.test.ts: the node typecheck of tests/ can't follow the planner's browser imports.
const plannerPath = '../src/ui/planner.ts'
type Plan = (
  prefs: never,
  input: { start: number[]; startAt: Date; mode: string; background?: boolean },
) => Promise<unknown>
const load = async () => (await import(/* @vite-ignore */ plannerPath)) as { plan: Plan }

describe('background plans', () => {
  it('wait for the plans on screen to come back before going to the router', async () => {
    const { plan } = await load()
    const prefs = {
      home: [0, 0],
      zones: { green: 5, yellow: 10, red: 15 },
      paintedCells: {},
      calendarEdits: {},
    } as never
    const at = new Date()
    const shown = plan(prefs, { start: [1, 1], startAt: at, mode: 'max' })
    const behind = plan(prefs, { start: [2, 2], startAt: at, mode: 'max', background: true })
    await tick()
    expect(sent.map((s) => s.start)).toEqual([[1, 1]])

    // Another route on screen asked for meanwhile still goes first.
    const next = plan(prefs, { start: [3, 3], startAt: at, mode: 'quick' })
    await tick()
    answer(sent[0].id)
    await shown
    await tick()
    expect(sent.map((s) => s.start)).toEqual([
      [1, 1],
      [3, 3],
    ])

    answer(sent[1].id)
    await next
    await tick()
    expect(sent.map((s) => s.start)).toEqual([
      [1, 1],
      [3, 3],
      [2, 2],
    ])
    answer(sent[2].id)
    await expect(behind).resolves.toMatchObject({ totalM: sent[2].id })
  })

  it('go straight to the router when nothing is being planned', async () => {
    const { plan } = await load()
    const prefs = {
      home: [0, 0],
      zones: { green: 5, yellow: 10, red: 15 },
      paintedCells: {},
      calendarEdits: {},
    } as never
    const before = sent.length
    const p = plan(prefs, { start: [4, 4], startAt: new Date(), mode: 'max', background: true })
    await tick()
    expect(sent.length).toBe(before + 1)
    answer(sent.at(-1)!.id)
    await p
  })
})
