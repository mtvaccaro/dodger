import { ApiError, api, markExpired, sendCode, setSession, signInWithCode, signOut, useSession } from '../store/session.ts'
import { clearAccountData, syncNow } from '../store/sync.ts'
import { deviceId } from './device.ts'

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

let available: Promise<boolean> | null = null
/**
 * Whether this server offers sign-in. /api/auth answers 503 until the env vars are set, and the dev and preview
 * servers have no /api at all; in either case the app doesn't ask. Checked once per launch.
 */
export function accountsAvailable(): Promise<boolean> {
  if (devAuth || devAccountAsk) return Promise.resolve(true)
  available ??= fetch('/api/auth/get-session')
    .then(async (r) => r.ok && (await r.json().then(() => true, () => false)))
    .catch(() => false)
  return available
}

const ASKED = 'dodger.accountAsked'
/** After Save spot: ask to sign in when signed out and sign-in is offered. "Not now" waits for the next save. */
export async function accountStepFor(): Promise<'ask' | 'none'> {
  if (devAccountAsk) return 'ask'
  if (useSession.getState().status !== 'signed-out') return 'none'
  if (sessionStorage.getItem(ASKED)) return 'none'
  return (await accountsAvailable()) ? 'ask' : 'none'
}
/** Not now: don't ask again until the app is opened again and another spot is saved. */
export const skipAccountAsk = () => sessionStorage.setItem(ASKED, '1')

export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim())

/** What went wrong, as the line to show. */
function message(e: unknown, stage: 'send' | 'code'): string {
  if (!(e instanceof ApiError) || e.status === 0) return 'Couldn’t reach Dodger. Check your connection and try again.'
  if (e.body.code === 'CODE_LIMIT' || e.status === 429) return 'Too many codes sent. Try again in an hour.'
  if (e.body.code === 'EMAIL_FAILED' || e.status === 502) return 'Couldn’t send the email. Try again in a minute.'
  if (e.status === 503) return 'Sign-in isn’t available right now. Try again later.'
  if (stage === 'code') {
    if (e.body.code === 'OTP_EXPIRED') return 'That code expired. Send a new one.'
    if (e.body.code === 'TOO_MANY_ATTEMPTS' || e.status === 403) return 'Too many tries. Send a new code.'
    return 'That code didn’t work. Check the email, or send a new code.'
  }
  return 'Enter an email address like name@example.com.'
}

/** Email a code. Returns the error line, or null when it's on its way. */
export async function requestCode(email: string): Promise<string | null> {
  if (!validEmail(email)) return 'Enter an email address like name@example.com.'
  if (devAccountAsk || devAuth) return null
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
  if (devAccountAsk || devAuth) {
    setSession({ token: DEV_FAKE_TOKEN, user: { id: 'dev', email: email.trim().toLowerCase() } })
    return null
  }
  // A different account than the one whose sign-in ended: that one's data leaves this phone first, so the two never mix.
  const before = useSession.getState().session
  if (before && before.user.email !== email.trim().toLowerCase()) {
    setSession(null)
    await clearAccountData()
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
  await signOut()
  await clearAccountData()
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
  await clearAccountData()
  return true
}
