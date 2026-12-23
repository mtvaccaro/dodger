/**
 * The simulator's clock, inside the app: any date and time, running at 1 to 10 times real speed. Patches Date, and
 * setTimeout and setInterval waits of half a second or more (stop detection's 90 s, the reroute wait), so a drive at
 * 5x behaves like the same drive in real time, five times faster. Animation frames and performance.now() keep real time.
 */
const RealDate = Date
/** The browser's own timers, unscaled, for the simulator's own loops. */
export const realSetTimeout = window.setTimeout.bind(window)
export const realSetInterval = window.setInterval.bind(window)

let simBase = RealDate.now()
let realBase = RealDate.now()
let rate = 1

export const simNow = () => simBase + (RealDate.now() - realBase) * rate
export const realNow = () => RealDate.now()
export const clockRate = () => rate

/** Jump to this time (ms since the epoch); it runs on from there. */
export function setClock(at: number) {
  simBase = at
  realBase = RealDate.now()
}

export function setRate(k: number) {
  simBase = simNow()
  realBase = RealDate.now()
  rate = Math.max(1, Math.min(10, k))
}

const scaled = (ms: unknown) => {
  const n = Number(ms) || 0
  return n >= 500 && rate > 1 ? n / rate : n
}

export function installClock(at: number | null) {
  if (at != null) setClock(at)
  function SimDate(this: unknown, ...args: unknown[]) {
    if (!new.target) return new RealDate(simNow()).toString()
    return args.length ? new (RealDate as unknown as new (...a: unknown[]) => Date)(...args) : new RealDate(simNow())
  }
  SimDate.prototype = RealDate.prototype
  SimDate.now = simNow
  SimDate.parse = RealDate.parse
  SimDate.UTC = RealDate.UTC
  window.Date = SimDate as unknown as DateConstructor
  window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) =>
    realSetTimeout(fn, scaled(ms), ...a)) as typeof window.setTimeout
  window.setInterval = ((fn: TimerHandler, ms?: number, ...a: unknown[]) =>
    realSetInterval(fn, scaled(ms), ...a)) as typeof window.setInterval
}
