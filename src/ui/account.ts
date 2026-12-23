import { track } from './analytics.ts'
import { BAD_EMAIL, errorLine } from './accountErrors.ts'
import { ApiError, api, markExpired, sendCode, setSession, signInWithCode, signOut, useSession } from '../store/session.ts'
import { clearAccountData, syncNow } from '../store/sync.ts'
import { deviceId } from './device.ts'
import { scheduleInApp } from './notify.ts'
import { clearSpot } from './push.ts'
import { create } from 'zustand'
import { cohortFor, gateFor, type AccountStep, type GateTrigger } from './accountGate.ts'
import { useParking } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'

/**
 * Accounts in the app: whether sign-in is offered, the sign-in steps with their errors as copy, and sign-out and
 * delete, which both leave a signed-out first run. The stores and sync are in src/store/ (session.ts, sync.ts).
 */

// Dev only: ?auth=signed-in|signed-out|expired fakes the session (no server calls), ?first=account opens the ask.
const devQuery = import.meta.env.DEV ? new URLSearchParams(location.search) : null
export const DEV_FAKE_TOKEN = 'dev-fake'
const devAuth = devQuery?.get('auth')
if (devAuth === 'signed-out') setSession(null)
if (devAuth === 'signed-in' || devAuth === 'expired') {
  setSession({ token: DEV_FAKE_TOKEN, user: { id: 'dev', email: 'you@example.com' } })
  if (devAuth === 'expired') markExpired()
}
export const devAccountAsk = devQuery?.get('first') === 'account'
// Dev only: ?account=wall|soft|none forces what Find a spot, a drive and Save spot ask. ?account=fail shows the wall
// with sending a code failing as a 429 would, so the fallback (Not now, nothing more asked this launch) can be seen.
const devAccount = devQuery?.get('account')
const devFail = devAccount === 'fail'
const devGate: AccountStep | null =
  devAccount === 'wall' || devAccount === 'soft' || devAccount === 'none' ? devAccount : devFail ? 'wall' : null
// The dev server and Vercel previews (not production): ?trial=expired starts this phone's free day 25 hours ago.
const trialQuery =
  import.meta.env.DEV || import.meta.env.VITE_VERCEL_ENV === 'preview' ? new URLSearchParams(location.search) : null
const devTrialExpired = trialQuery?.get('trial') === 'expired'

let available: Promise<boolean> | null = null
/**
 * Whether this server offers sign-in. /api/auth answers 503 until the env vars are set, and the dev and preview
 * servers have no /api at all; in either case the app doesn't ask. Checked once per launch.
 */
export function accountsAvailable(): Promise<boolean> {
  if (devAuth || devAccountAsk || devGate) return Promise.resolve(true)
  available ??= fetch('/api/auth/get-session')
    .then(async (r) => r.ok && (await r.json().then(() => true, () => false)))
    .catch(() => false)
  return available
}

/**
 * Sign-out, delete, or a different email: the phone's account data goes, and so do the old spot's reminders. In-app
 * timers stop, and the push server drops this device's spot, so nothing fires for a car the phone no longer has.
 */
async function clearPhone() {
  await clearAccountData()
  scheduleInApp([])
  await clearSpot()
}

const COHORT = 'dodger.accountCohort'
const SOFT_ASKED = 'dodger.accountSoftAsked'
/** When this phone's free day started. Kept through sign-out (clearAccountData leaves it), so that isn't a new day. */
const FIRST_USED = 'dodger.firstUsedAt'
const saves = () => {
  const { car, history } = useParking.getState()
  return history.length + (car ? 1 : 0)
}
const store = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch {
    // Private mode and full storage: the clock starts again next launch.
  }
}
const startDay = (at = Date.now()) => store(FIRST_USED, String(at))

/**
 * At launch, after the saved spots load. The first launch of this version decides whether the phone was already in
 * use (beta). A new phone's free day starts now; a beta phone's starts when it dismisses the one soft ask.
 */
export function startTrialClock() {
  const mark = () => {
    if (!localStorage.getItem(COHORT))
      store(COHORT, cohortFor({ onboarded: usePrefs.getState().onboarded, saves: saves() }))
    const beta = localStorage.getItem(COHORT) === 'beta'
    if (!localStorage.getItem(FIRST_USED) && (!beta || localStorage.getItem(SOFT_ASKED))) startDay()
    if (devTrialExpired) startDay(Date.now() - 25 * 3_600_000)
  }
  if (useParking.persist.hasHydrated()) mark()
  else useParking.persist.onFinishHydration(mark)
}

/** What Find a spot, a drive or Save spot asks first: nothing, the soft ask (Not now) or the wall. See accountGate.ts. */
export async function accountStepFor(): Promise<AccountStep> {
  if (devGate) return relaxed ? 'none' : devGate
  if (useSession.getState().status !== 'signed-out') return 'none'
  const first = Number(localStorage.getItem(FIRST_USED))
  const step = gateFor({
    available: await accountsAvailable(),
    status: useSession.getState().status,
    cohort: localStorage.getItem(COHORT) === 'beta' ? 'beta' : 'new',
    softAsked: !!localStorage.getItem(SOFT_ASKED),
    firstUsedAt: first > 0 ? first : null,
    now: Date.now(),
  })
  // After a failure on Dodger's side this launch, nothing more is asked until the app is opened again: the wall on
  // screen offers Not now (AccountAsk), and later routes, drives and saves go straight through.
  return relaxed ? 'none' : step
}

/** Not now on the beta ask: it doesn't come again, and the free day starts. */
export function softAskDismissed() {
  store(SOFT_ASKED, '1')
  if (!localStorage.getItem(FIRST_USED)) startDay()
}

// Signing in starts the free day if it hadn't started (a beta phone that never dismissed its ask), so signing out
// later doesn't hand it a fresh day.
useSession.subscribe((s, prev) => {
  if (s.status === 'signed-in' && prev.status !== 'signed-in' && !localStorage.getItem(FIRST_USED)) startDay()
})

type GateOpen = { step: 'soft' | 'wall'; trigger: GateTrigger; done: (go: boolean) => void }
/** The ask or wall showing over the app, if any (AccountGate.tsx draws it). */
export const useAccountGate = create<{ open: GateOpen | null }>(() => ({ open: null }))

/**
 * Before building a route, starting a drive or saving a spot: true to go on (no ask, signed in, or Not now on the
 * soft ask), false to stop (Back at the wall).
 */
export async function requireAccount(trigger: GateTrigger): Promise<boolean> {
  const step = await accountStepFor()
  if (step === 'none') return true
  useAccountGate.getState().open?.done(false)
  return new Promise<boolean>((resolve) =>
    useAccountGate.setState({
      open: {
        step,
        trigger,
        done: (go) => {
          useAccountGate.setState({ open: null })
          resolve(go)
        },
      },
    }),
  )
}

export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim())

/** The line to show for a failed send or sign-in; failures the person can't fix are tracked as `account_error`. */
function message(e: unknown, stage: 'send' | 'code'): string {
  const { line, unexpected, serverFault } = errorLine(e, stage)
  if (unexpected) track('account_error', unexpected)
  if (serverFault && !relaxed) {
    relaxed = { stage, status: e instanceof ApiError ? e.status : 0 }
    if (onWall)
      track('account_wall_left', {
        trigger: onWall,
        step: stage === 'send' ? 'email' : 'code',
        reason: 'server_error',
        status: relaxed.status,
      })
  }
  return line
}

/**
 * The wall never traps anyone: once sending or checking a code fails on Dodger's side this launch, the wall turns
 * into the ask with Not now, and no new wall goes up until the app is opened again.
 */
let relaxed: { stage: 'send' | 'code'; status: number } | null = null
let onWall: GateTrigger | null = null
export const wallRelaxed = () => !!relaxed
/** AccountAsk says when the wall is the screen showing, so a fallback from it is counted as leaving the wall. */
export const setOnWall = (trigger: GateTrigger | null) => void (onWall = trigger)

/** Email a code. Returns the error line, or null when it's on its way. */
export async function requestCode(email: string): Promise<string | null> {
  if (!validEmail(email)) return BAD_EMAIL
  if (devFail) return message(new ApiError(429, { code: 'CODE_LIMIT' }), 'send')
  if (devAccountAsk || devAuth || devGate) return null
  try {
    await sendCode(email.trim().toLowerCase())
    return null
  } catch (e) {
    return message(e, 'send')
  }
}

/** Sign in with the code. Returns the error line, or null when signed in (sync starts by itself). */
export async function submitCode(email: string, code: string): Promise<string | null> {
  const otp = code.replace(/\D/g, '')
  if (otp.length !== 6) return 'Enter the 6 digits from the email.'
  if (devAccountAsk || devAuth || devGate) {
    setSession({ token: DEV_FAKE_TOKEN, user: { id: 'dev', email: email.trim().toLowerCase() } })
    return null
  }
  // A different account than the one whose sign-in ended: that one's data leaves this phone first, so the two never mix.
  const before = useSession.getState().session
  if (before && before.user.email !== email.trim().toLowerCase()) {
    setSession(null)
    await clearPhone()
  }
  try {
    await signInWithCode(email.trim().toLowerCase(), otp)
    return null
  } catch (e) {
    return message(e, 'code')
  }
}

/**
 * Sign out: send anything unsaved first, end the session, and clear the account's data from this phone. Returns false,
 * changing nothing, when this phone has changes the server couldn't take (offline): signing out would lose them.
 * An expired session signs out anyway; the server had everything up to when it ended.
 */
export async function signOutHere(): Promise<boolean> {
  const s = useSession.getState()
  if (s.status === 'signed-in' && s.session?.token !== DEV_FAKE_TOKEN && !(await syncNow())) return false
  // While the session still works: off the account on the server, so its other phones' cars leave this one alone.
  // If this doesn't get through, the next push call without a session does it (linkIfSignedIn in api/_lib/account.js).
  if (s.status === 'signed-in' && s.session?.token !== DEV_FAKE_TOKEN) await clearSpot({ unlink: true })
  await signOut()
  await clearPhone()
  return true
}

/** Delete the account on the server, then clear this phone. Returns false if the server couldn't be reached. */
export async function deleteAccountHere(): Promise<boolean> {
  const s = useSession.getState().session
  if (s && s.token !== DEV_FAKE_TOKEN) {
    try {
      await api.deleteAccount(deviceId())
    } catch (e) {
      // Already gone (410 from another phone) counts as deleted.
      if (!(e instanceof ApiError && e.status === 410)) return false
    }
  }
  setSession(null)
  await clearPhone()
  return true
}
