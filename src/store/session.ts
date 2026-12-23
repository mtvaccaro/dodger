import { create } from 'zustand'
import type { ServerCopy } from './merge.ts'

/**
 * The account session on this device: the bearer token from sign-in and who it belongs to, in localStorage under
 * "dodger.session". Signed out, nothing here exists and the app works as it always has. `status` is 'expired' when
 * the server stopped taking the token (401) or the account was deleted elsewhere (410): sync stops, local data stays,
 * and the app can ask to sign in again.
 */
export type SessionUser = { id: string; email: string }
export type Session = { token: string; user: SessionUser }
type State = { session: Session | null; status: 'signed-out' | 'signed-in' | 'expired' }

const KEY = 'dodger.session'

function load(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return s && typeof s.token === 'string' && s.user?.id ? s : null
  } catch {
    return null
  }
}

const initial = typeof localStorage === 'undefined' ? null : load()
export const useSession = create<State>()(() => ({
  session: initial,
  status: initial ? (localStorage.getItem(`${KEY}.expired`) ? 'expired' : 'signed-in') : 'signed-out',
}))

export function setSession(s: Session | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s))
  else localStorage.removeItem(KEY)
  localStorage.removeItem(`${KEY}.expired`)
  useSession.setState({ session: s, status: s ? 'signed-in' : 'signed-out' })
}

/** The token to send with other calls (push), when signed in for real. */
export function bearerToken(): string | null {
  const s = useSession.getState()
  return s.status === 'signed-in' && s.session && s.session.token !== 'dev-fake' ? s.session.token : null
}

export function markExpired() {
  if (!useSession.getState().session) return
  localStorage.setItem(`${KEY}.expired`, '1')
  useSession.setState({ status: 'expired' })
}

// ---------- The API ----------

/** A failed call: `status` 0 means the network, not the server. */
export class ApiError extends Error {
  readonly status: number
  readonly body: Record<string, unknown>
  constructor(status: number, body: Record<string, unknown> = {}) {
    super(`api ${status}`)
    this.status = status
    this.body = body
  }
}

async function call<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<{ data: T; res: Response }> {
  const headers: Record<string, string> = body === undefined ? {} : { 'content-type': 'application/json' }
  const payload = body === undefined ? undefined : JSON.stringify(body)
  if (token) headers.authorization = `Bearer ${token}`
  let res: Response
  try {
    // keepalive: a write still goes through when the app is hidden or closed right after (sync flushes on hide).
    // Browsers cap keepalive bodies at 64 KB.
    const keepalive = method !== 'GET' && (payload?.length ?? 0) < 60_000
    res = await fetch(path, { method, headers, body: payload, ...(keepalive ? { keepalive } : {}) })
  } catch {
    throw new ApiError(0)
  }
  const data = (await res.json().catch(() => ({}))) as T & Record<string, unknown>
  if (!res.ok) throw new ApiError(res.status, data)
  return { data, res }
}

/** A call as the signed-in user. A 401 or 410 marks the session expired. */
async function me<T>(method: string, path: string, body?: unknown): Promise<T> {
  const s = useSession.getState()
  if (!s.session || s.status !== 'signed-in') throw new ApiError(401)
  // The dev server's faked session (?auth=signed-in) has no server behind it.
  if (s.session.token === 'dev-fake') throw new ApiError(0)
  try {
    return (await call<T>(method, path, body, s.session.token)).data
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 410)) markExpired()
    throw e
  }
}

/** Email a sign-in code. 429 with code CODE_LIMIT when too many were sent. */
export const sendCode = (email: string) =>
  call('POST', '/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' }).then(() => undefined)

/** Sign in with the emailed code and keep the session on this device. */
export async function signInWithCode(email: string, otp: string): Promise<Session> {
  const { data, res } = await call<{ token?: string; user?: SessionUser }>('POST', '/api/auth/sign-in/email-otp', { email, otp })
  const token = res.headers.get('set-auth-token') ?? data.token
  if (!token || !data.user) throw new ApiError(500, data)
  const s = { token, user: { id: data.user.id, email: data.user.email } }
  setSession(s)
  return s
}

/** End the session on the server (best effort) and forget it here. Clearing the device's data is the caller's job. */
export async function signOut() {
  const token = useSession.getState().session?.token
  setSession(null)
  if (token) await call('POST', '/api/auth/sign-out', {}, token).catch(() => undefined)
}

export type MeResponse = ServerCopy & { user: { id: string; email: string | null }; nextBefore: string | null }

export const api = {
  /** Everything the server has, every page of history (oldest pages last). */
  async pull(): Promise<MeResponse> {
    const first = await me<MeResponse>('GET', '/api/me')
    let next = first.nextBefore
    for (let i = 0; next && i < 40; i++) {
      const page = await me<MeResponse>('GET', `/api/me?before=${encodeURIComponent(next)}`)
      first.history.push(...page.history)
      next = page.nextBefore
    }
    return first
  },
  putPrefs: (data: unknown, updatedAt: string) =>
    me<{ saved: boolean; prefs: { data: Record<string, unknown>; updatedAt: string } }>('PUT', '/api/me/prefs', { data, updatedAt }),
  putCar: (car: unknown) => me<{ car: unknown }>('PUT', '/api/me/car', { car }),
  leave: (id: string, leftAt: string, ticket: boolean, car?: unknown) =>
    me<{ result: string }>('POST', '/api/me/car/leave', { id, leftAt, ticket, car }),
  deleteAccount: (deviceId: string) => me<{ deleted: boolean }>('DELETE', '/api/me', { deviceId }),
}
