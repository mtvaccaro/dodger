import { useSyncExternalStore } from 'react'
import { simEvent } from '../dev/sim/bus.ts'

/**
 * Spoken guidance through the browser's own speech (DODGER-258; what to say is src/engine/voice.ts). On by default,
 * remembered on this phone (`dodger.voice`), never synced. iPhone plays speech only after a tap has spoken once, so
 * Start driving and the drive card's toggle call `unlockVoice()`.
 *
 * Dev and preview builds: `?voice=on|off` sets it for the visit, and `?voice=log` says nothing and logs each line to the
 * console and `window.__voiceLog` instead (the e2e reads it), taking about as long as speaking would. Automated browsers
 * (`navigator.webdriver`) always do that, so no test run plays speech on the machine.
 */

const KEY = 'dodger.voice'
const synth: SpeechSynthesis | null = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null

const devVoice: string | null =
  import.meta.env.DEV || __SIM__ ? new URLSearchParams(location.search).get('voice') : null
// Automated browsers (Playwright, any test) never make a sound: they log instead.
const logOnly = devVoice === 'log' || (typeof navigator !== 'undefined' && navigator.webdriver === true)

export const voiceSupported = !!synth || logOnly

let on = devVoice === 'off' ? false : devVoice ? true : localStorage.getItem(KEY) !== 'off'
const subs = new Set<() => void>()

export const voiceOn = () => voiceSupported && on

export function setVoiceOn(v: boolean) {
  on = v
  try {
    localStorage.setItem(KEY, v ? 'on' : 'off')
  } catch {
    // Private mode: it holds for this visit.
  }
  if (!v) stopVoice()
  subs.forEach((f) => f())
}

export function useVoiceOn(): boolean {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    voiceOn,
  )
}

let unlocked = false
/** Call inside a tap: iPhone needs speech started from a user gesture once before it will speak from a timer. */
export function unlockVoice() {
  if (!synth || unlocked || logOnly) return
  unlocked = true
  try {
    const u = new SpeechSynthesisUtterance('')
    u.volume = 0
    synth.speak(u)
  } catch {
    unlocked = false
  }
}

let busyUntil = 0
let current: SpeechSynthesisUtterance | null = null

/** A line is being said. */
export function voiceBusy(): boolean {
  if (logOnly) return Date.now() < busyUntil
  return !!synth && (synth.speaking || synth.pending)
}

/** The voice that sounds most natural for US English: a local one, preferring the enhanced or premium ones. */
function pickVoice(): SpeechSynthesisVoice | null {
  const all = synth?.getVoices() ?? []
  const en = all.filter((v) => v.lang.replace('_', '-').startsWith('en-US'))
  const rank = (v: SpeechSynthesisVoice) =>
    (v.localService ? 4 : 0) + (/premium|enhanced|natural/i.test(v.name) ? 2 : 0) + (v.default ? 1 : 0)
  return en.sort((a, b) => rank(b) - rank(a))[0] ?? null
}

/** Say one line if voice is on and nothing is being said; `onDone` runs when it ends. False when it wasn't said. */
export function say(text: string, onDone?: () => void): boolean {
  if (!voiceOn() || voiceBusy()) return false
  if (__SIM__) simEvent('voice', { text })
  if (logOnly) {
    const w = window as unknown as { __voiceLog?: string[] }
    ;(w.__voiceLog ??= []).push(text)
    console.info('[voice]', text)
    // About 70 ms a character, as a voice at normal speed.
    const ms = text.length * 70
    busyUntil = Date.now() + ms
    setTimeout(() => onDone?.(), ms)
    return true
  }
  try {
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'en-US'
    const v = pickVoice()
    if (v) u.voice = v
    u.rate = 1.05
    const done = () => {
      if (current === u) current = null
      onDone?.()
    }
    u.onend = done
    u.onerror = done
    current = u
    synth!.speak(u)
    return true
  } catch {
    return false
  }
}

/** Stop anything being said: the drive ended, or voice turned off. */
export function stopVoice() {
  busyUntil = 0
  current = null
  try {
    synth?.cancel()
  } catch {
    // Nothing to stop.
  }
}
