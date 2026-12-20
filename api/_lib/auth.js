/**
 * Who is calling: the app sends the auth provider's session token as `Authorization: Bearer <token>`, and this checks
 * it. Clerk for now; everything provider-specific stays in this file, so changing providers changes only it.
 *
 * Clerk session tokens are short-lived JWTs (about a minute) that the client SDK refreshes. With CLERK_JWT_KEY set,
 * they're checked with no network call; without it, against Clerk's published keys (fetched once and cached).
 */
import { createClerkClient, verifyToken } from '@clerk/backend'
import { origin } from './push.js'

const env = (k) => process.env[k]?.trim() || undefined

/** The env vars auth needs that aren't set. */
export function missingAuthConfig() {
  return env('CLERK_SECRET_KEY') ? [] : ['CLERK_SECRET_KEY']
}

/**
 * Origins allowed to have issued the token (Clerk's `azp` claim), so a token minted for another site on a shared
 * parent domain isn't accepted here. CLERK_AUTHORIZED_PARTIES (comma-separated) overrides the default, which is the
 * site's own origin.
 */
export function authorizedParties() {
  const list = env('CLERK_AUTHORIZED_PARTIES')
  return list ? list.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean) : [origin()]
}

/** The bearer token, or null. */
export function bearer(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
  return m ? m[1] : null
}

/**
 * The signed-in user's id, or null when there's no token or it doesn't verify (expired, wrong key, wrong origin).
 * @param {Request} req @returns {Promise<string | null>}
 */
export async function userIdFrom(req) {
  const token = bearer(req)
  if (!token) return null
  try {
    const r = await verifyToken(token, {
      secretKey: env('CLERK_SECRET_KEY'),
      jwtKey: env('CLERK_JWT_KEY'),
      authorizedParties: authorizedParties(),
    })
    const sub = /** @type {{ sub?: unknown } | undefined} */ (r.data)?.sub
    return !r.errors && typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}

let _clerk = null
const clerk = () => (_clerk ??= createClerkClient({ secretKey: env('CLERK_SECRET_KEY') }))

/** The user's primary email, from the provider; null if it can't be read. Session tokens don't carry it. */
export async function emailOf(userId) {
  try {
    const u = await clerk().users.getUser(userId)
    return u.primaryEmailAddress?.emailAddress ?? null
  } catch {
    return null
  }
}

/** Delete the user at the provider, which ends all of their sessions. A user already gone counts as deleted. */
export async function deleteAuthUser(userId) {
  try {
    await clerk().users.deleteUser(userId)
  } catch (e) {
    if (e?.status !== 404) throw e
  }
}
