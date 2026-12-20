import { useSyncExternalStore, type ReactNode } from 'react'

/**
 * Short confirmations that go away by themselves, in place of a drawer that has to be dismissed. One at a time: a
 * new toast replaces the one showing. `toast()` works from anywhere; `<Toasts />` (Toast.tsx, in App) draws it.
 */
export type ToastOptions = {
  /** What it says. May be a component that updates while it shows (a reminder state settling, say). */
  content: ReactNode
  /** Tapping it does this, and it closes. A chevron says it's tappable. */
  onTap?: () => void
  /** What a screen reader hears for the tap, after the content. */
  tapLabel?: string
  /** How long it stays, in ms. A tappable toast gets longer by default. */
  ms?: number
}

export type Shown = ToastOptions & { id: number }

let current: Shown | null = null
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())

export function toast(t: ToastOptions) {
  current = { ...t, id: nextId++ }
  emit()
}

/** Close the toast `id`, unless a newer one has replaced it. */
export function dismissToast(id?: number) {
  if (id != null && current?.id !== id) return
  current = null
  emit()
}

export function useToast() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    () => current,
  )
}
