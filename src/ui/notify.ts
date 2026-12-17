import type { Reminder } from '../engine/reminders.ts'

const timers: number[] = []

export const notificationsSupported = () => typeof Notification !== 'undefined'

export async function enableNotifications(): Promise<boolean> {
  if (!notificationsSupported()) return false
  if (Notification.permission === 'granted') return true
  return (await Notification.requestPermission()) === 'granted'
}

/**
 * Show reminders as notifications while the app stays open. Browsers can't schedule notifications for a closed
 * web app without a push server, so the calendar export is the dependable path.
 */
export function scheduleInApp(reminders: Reminder[]) {
  while (timers.length) clearTimeout(timers.pop())
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  const now = Date.now()
  for (const r of reminders) {
    const wait = r.at.getTime() - now
    if (wait < 0 || wait > 2 ** 31 - 1) continue
    timers.push(
      window.setTimeout(async () => {
        const reg = await navigator.serviceWorker?.getRegistration()
        const opts: NotificationOptions = { body: r.body, tag: r.kind, data: { url: r.url } }
        if (reg) await reg.showNotification(r.title, opts)
        else new Notification(r.title, opts)
      }, wait),
    )
  }
}

export function downloadIcs(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
