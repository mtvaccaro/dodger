import type { SoundEvent } from './lapScene.ts'

/**
 * Victory Lap sounds, synthesized with Web Audio so there's nothing to download or cache: a soft blip for each
 * beat the car passes on its trail (climbing a major scale as the lap goes on), a brighter tick for each block, a chord and a
 * shimmer when it parks, and quiet ticks while the score counts up.
 *
 * The scene hands over every sound with its time, and they're all scheduled on the audio clock at once, so they land
 * exactly on time however the frames go. The same schedule, sent to a recording stream, is the video's soundtrack.
 *
 * iOS only lets a page start audio from a tap, so `unlockLapSound()` runs on the "Save spot" tap, before the save's
 * awaits. On iPhone, Web Audio follows the ring/silent switch, so a phone on silent stays silent.
 */

const KEY = 'dodger.lapSound'
let ctx: AudioContext | null = null

export const lapSoundOn = () => localStorage.getItem(KEY) !== 'off'
export const setLapSoundOn = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

/** Create or resume the audio context. Call from a tap. */
export function unlockLapSound() {
  // Browser tests (Playwright sets navigator.webdriver) stay silent: they run on Matt's laptop.
  if (typeof navigator !== 'undefined' && navigator.webdriver) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch {
    ctx = null
  }
}

/** The audio context, if it's running (a tap has unlocked it). */
export const lapAudio = () => (ctx && ctx.state === 'running' ? ctx : null)

/** One enveloped oscillator note. */
function note(
  a: BaseAudioContext,
  out: AudioNode,
  freq: number,
  at: number,
  dur: number,
  gain: number,
  type: OscillatorType,
) {
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, at)
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(gain, at + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(out)
  o.start(at)
  o.stop(at + dur + 0.02)
}

// A major scale from A4, so the blips climb as the lap goes on.
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24]
const hz = (semi: number) => 440 * 2 ** (semi / 12)

function play(a: BaseAudioContext, out: AudioNode, e: SoundEvent, t: number) {
  switch (e.kind) {
    case 'blip':
      note(a, out, hz(SCALE[Math.min(SCALE.length - 1, Math.floor(e.v * SCALE.length))]), t, 0.07, 0.05, 'triangle')
      break
    case 'block':
      note(a, out, hz(24), t, 0.12, 0.05, 'sine')
      note(a, out, hz(31), t + 0.04, 0.1, 0.03, 'sine')
      break
    case 'fanfare':
      ;[0, 4, 7, 12].forEach((s, i) => note(a, out, hz(s - 5), t + i * 0.07, 0.5, 0.07, 'triangle'))
      ;[12, 16, 19].forEach((s) => note(a, out, hz(s - 5), t + 0.3, 1.1, 0.045, 'sine'))
      for (let i = 0; i < 6; i++) note(a, out, hz(31 + ((i * 5) % 12)), t + 0.32 + i * 0.05, 0.18, 0.015, 'sine')
      break
    case 'score':
      note(a, out, 900 + e.v * 700, t, 0.03, 0.02, 'square')
      break
  }
}

/**
 * Schedule `events` (ms from the scene's start) so that scene time `from` plays now. Events before `from` are dropped.
 * Plays to the speakers unless `dest` is given. Returns a function that silences whatever hasn't played.
 */
export function scheduleLap(events: SoundEvent[], from: number, a: BaseAudioContext, dest?: AudioNode): () => void {
  const master = a.createGain()
  master.connect(dest ?? a.destination)
  const t0 = a.currentTime + 0.03 - from / 1000
  for (const e of events) if (e.at >= from) play(a, master, e, t0 + e.at / 1000)
  return () => {
    master.gain.setTargetAtTime(0, a.currentTime, 0.015)
    setTimeout(() => master.disconnect(), 120)
  }
}
