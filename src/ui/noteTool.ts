import { useSyncExternalStore } from 'react'
import { toJpeg } from 'html-to-image'
import { useParking } from '../store/parking.ts'
import { fmtWhen } from './format.ts'
import { isStandalone } from './platform.ts'

/**
 * Matt's Note tool: on his phone only (unlocked with NOTES_KEY on the You tab), a tab on the screen's edge sends a line,
 * a picture of the screen and where it was taken to the "Matt's UX notes" page in Notion (api/notes.js).
 */
const KEY = 'dodger.notesKey'
const listeners = new Set<() => void>()

export const notesKey = () => localStorage.getItem(KEY)
export const notesOn = () => !!notesKey()
export const useNotesOn = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    notesOn,
  )

/** Checks the key with the server, then keeps it on this device. Resolves to what went wrong, or null. */
export async function unlockNotes(key: string): Promise<string | null> {
  const res = await post({ key, check: true })
  if (res === 401) return 'That key doesn’t match.'
  if (res === 503) return 'Notes aren’t set up on the server yet.'
  if (res === 424) return 'Notion can’t see your UX notes page. Add the Dodger connection to it.'
  if (res !== 200) return 'Couldn’t reach the server.'
  localStorage.setItem(KEY, key)
  listeners.forEach((f) => f())
  return null
}

export function lockNotes() {
  localStorage.removeItem(KEY)
  listeners.forEach((f) => f())
}

async function post(body: object): Promise<number> {
  try {
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return res.status
  } catch {
    return 0
  }
}

/** Sends a note. Resolves true when it reached Notion. */
export async function sendNote(text: string, images: string[], context: string[]) {
  const key = notesKey()
  if (!key) return false
  return (await post({ key, text, images, context })) === 200
}

const visible = (el: Element) => (el as HTMLElement).offsetParent !== null || getComputedStyle(el).position === 'fixed'

/** Where the note was taken, in enough detail to open the same screen again. */
export function noteContext(): string[] {
  const titles = [...document.querySelectorAll('h1, h2')]
    .filter((el) => visible(el) && !el.closest('.note-ui'))
    .map((el) => el.textContent?.trim())
    .filter(Boolean)
    .slice(0, 4)
  const dialogs = [...document.querySelectorAll('[aria-modal="true"]')]
    .filter((el) => !el.closest('.note-ui'))
    .map((el) => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() || 'a dialog')
  const car = useParking.getState().car
  const ua = navigator.userAgent
  const os = /iPhone OS ([\d_]+)/.exec(ua)?.[1]?.replace(/_/g, '.')
  return [
    `Screen: ${titles.join(' · ') || '(no heading)'}${dialogs.length ? ` · open: ${dialogs.join(', ')}` : ''}`,
    `URL: ${location.pathname}${location.search}${location.hash}`,
    car
      ? `Parked: ${car.place} · move by ${car.deadline ? fmtWhen(new Date(car.deadline)) : 'none'} · block ${car.faceId}`
      : 'Not parked',
    `Build: ${__BUILD__}`,
    `Device: ${os ? `iPhone, iOS ${os}` : ua.slice(0, 120)} · ${innerWidth}×${innerHeight} @${devicePixelRatio}x · ${isStandalone() ? 'Home Screen app' : 'browser'}${navigator.onLine ? '' : ' · offline'}`,
    `Taken: ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })}`,
  ]
}

/** A picture of what's on screen now, without the Note tool itself. Null if the browser can't draw it. */
export async function captureScreen(): Promise<string | null> {
  try {
    return await toJpeg(document.body, {
      quality: 0.75,
      pixelRatio: Math.min(devicePixelRatio, 2),
      width: innerWidth,
      height: innerHeight,
      backgroundColor: '#000',
      filter: (n) => !(n instanceof HTMLElement && n.classList.contains('note-ui')),
    })
  } catch {
    return null
  }
}

/** A photo picked from the library (an iPhone screenshot, say), shrunk to a size Notion takes quickly. */
export function shrinkImage(file: File, max = 1600): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', 0.8))
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}
