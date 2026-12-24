import { useEffect } from 'react'
import { nyDay } from '../engine/time.ts'
import { useParking } from '../store/parking.ts'
import { track, trackOnce } from './analytics.ts'
import { refreshLiveAsp } from './liveAsp.ts'
import { reminderKey, syncReminders } from './parkActions.ts'
import { refreshPush } from './push.ts'

/** How the app was opened, read before anything rewrites the URL. */
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
export const launch = {
  fromPush: params.get('from') === 'push',
  /** Which reminder was tapped. */
  kind: params.get('kind'),
  /** A notification button: "moved" (I moved the car). */
  action: params.get('action'),
}

let movedTaken = false
/** "I moved the car" from a notification, answered once: true the first time it's asked, then false. */
export function takeMovedAction() {
  if (launch.action !== 'moved' || movedTaken) return false
  movedTaken = true
  return true
}

const ymd = (d: Date) => {
  const x = nyDay(d, 0)
  return `${x.year}-${x.month}-${x.day}`
}

/**
 * Once per launch, after the parked car has loaded: count push opens and returns on move day, pick up snow and
 * emergency suspensions (again whenever the app comes back to the front), refresh the push subscription, and re-send
 * the spot if the server never confirmed it (offline when it was saved, say).
 */
export function useLaunch() {
  useEffect(() => {
    const run = async () => {
      if (launch.fromPush) track('reminder_opened', { reminder_type: 'push', kind: launch.kind, action: launch.action })
      const car = useParking.getState().car
      if (car?.deadline && ymd(car.deadline) === ymd(new Date()))
        trackOnce('returned_next_cleaning_day', car.id, { from_push: launch.fromPush })
      // A changed move time re-sends the reminders itself.
      const moved = await refreshLiveAsp(true)
      await refreshPush()
      const now = useParking.getState().car
      if (!moved && (!now || now.pushFor !== reminderKey(now))) await syncReminders()
    }
    const onShow = () => {
      if (document.visibilityState === 'visible' && useParking.persist.hasHydrated()) void refreshLiveAsp()
    }
    document.addEventListener('visibilitychange', onShow)
    let unsub: (() => void) | undefined
    if (useParking.persist.hasHydrated()) void run()
    else unsub = useParking.persist.onFinishHydration(() => void run())
    return () => {
      document.removeEventListener('visibilitychange', onShow)
      unsub?.()
    }
  }, [])
}
