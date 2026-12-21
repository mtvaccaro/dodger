import { useEffect, useState } from 'react'

/** The current time, ticking every `ms` and when the page comes back to the front. */
export function useNow(ms = 60_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const id = setInterval(tick, ms)
    const shown = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', shown)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', shown)
    }
  }, [ms])
  return now
}
