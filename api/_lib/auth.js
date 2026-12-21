/**
 * Sign-in for accounts: Better Auth, self-hosted on the same Postgres as the account data. Sign-in is an emailed
 * 6-digit code (no passwords, no links). Codes go out through Resend.
 *
 * Better Auth's own endpoints live under /api/auth: only the four the app needs, each its own file in api/auth/
 * (Vercel has no catch-all routes outside Next.js). Its tables are auth_users, auth_sessions, auth_accounts and
 * auth_verifications (db/migrations/002_auth.sql); Dodger's own data hangs off `users`, keyed by the same user id.
 *
 * Sessions last 60 days and renew while in use. The app keeps the session token and sends it as
 * `Authorization: Bearer <token>` (the bearer plugin); a same-origin cookie works too.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { Pool } from '@neondatabase/serverless'
import { APIError, betterAuth } from 'better-auth'
import { bearer, emailOTP } from 'better-auth/plugins'
import { databaseUrl, missingDbConfig } from './db.js'
import { clientKey, json, origin, rateLimit } from './push.js'

const env = (k) => process.env[k]?.trim() || undefined
const DAY_S = 86_400

/** Limits on sending codes: Resend's free plan sends 100 emails a day, shared with the landing page's question alerts. */
export const CODE_LIMITS = { perDay: 90, perEmailHour: 5, perIpHour: 10 }

/** The env vars auth needs that aren't set. Sending codes also needs RESEND_API_KEY (missingCodeConfig). */
export function missingAuthConfig() {
  return env('BETTER_AUTH_SECRET') ? [] : ['BETTER_AUTH_SECRET']
}
export const missingCodeConfig = () => (env('RESEND_API_KEY') ? [] : ['RESEND_API_KEY'])

/**
 * Vercel's own URLs for this deployment, on a preview only: the deployment URL and the branch URL, so sign-in works
 * when the preview is opened from either. Production trusts only its own origin.
 */
function previewOrigins() {
  if (env('VERCEL_ENV') !== 'preview') return []
  return [env('VERCEL_URL'), env('VERCEL_BRANCH_URL')].filter(Boolean).map((h) => `https://${h}`)
}

/** Where auth lives: the preview's own URL on a preview, else the site. Cookies and links follow it. */
export const authOrigin = () => previewOrigins()[0] ?? origin()

/**
 * Sites allowed to call the auth endpoints: the site itself, a preview's own URLs, plus AUTH_TRUSTED_ORIGINS
 * (comma-separated, e.g. dev).
 */
export function trustedOrigins() {
  const extra = (env('AUTH_TRUSTED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean)
  return [...new Set([origin(), ...previewOrigins(), ...extra])]
}

const redisOn = () => !!(env('UPSTASH_REDIS_REST_URL') ?? env('KV_REST_API_URL'))

/**
 * Why the current request's code didn't go out. Better Auth logs and swallows an error from sendVerificationOTP and
 * answers 200, so sendCode notes the failure here and handle() turns it into the response.
 * @type {AsyncLocalStorage<{ failed?: 'limit' | 'email' }>}
 */
const sending = new AsyncLocalStorage()

function fail(why) {
  const box = sending.getStore()
  if (!box) throw new APIError(why === 'limit' ? 'TOO_MANY_REQUESTS' : 'BAD_GATEWAY', { message: why })
  box.failed = why
}

/** Email one sign-in code, unless this email or the whole day has had its share. */
async function sendCode({ email, otp }) {
  if (redisOn()) {
    const over =
      (await rateLimit('code-email', email, CODE_LIMITS.perEmailHour, 3600)) ??
      (await rateLimit('code-day', 'all', CODE_LIMITS.perDay, DAY_S))
    if (over) return fail('limit')
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env('AUTH_EMAIL_FROM') ?? 'Dodger <hello@dodger.nyc>',
      to: [email],
      subject: `${otp} is your Dodger code`,
      text: `${otp} is your Dodger sign-in code. Enter it in the app within 10 minutes.\n\nIf you didn’t ask for it, ignore this email. No one can sign in without the code.`,
    }),
  })
  if (res.ok) return
  console.error('code email failed', res.status, (await res.text()).slice(0, 200))
  fail(res.status === 429 ? 'limit' : 'email')
}

let _pool = null
const pool = () => {
  if (!_pool) {
    _pool = new Pool({ connectionString: databaseUrl() })
    // An idle connection dropped by Neon mustn't crash the function; the pool reconnects on the next query.
    _pool.on('error', (e) => console.error('db pool', e.message))
  }
  return _pool
}

/** Build the auth instance. Exported for tests, which pass their own database. */
export function makeAuth(database) {
  return betterAuth({
    appName: 'Dodger',
    baseURL: authOrigin(),
    basePath: '/api/auth',
    secret: env('BETTER_AUTH_SECRET'),
    trustedOrigins: trustedOrigins(),
    database,
    telemetry: { enabled: false },
    // The origin check is on by default, but Better Auth turns it off under test runners; keep it on there too.
    advanced: { ipAddress: { disableIpTracking: true }, disableOriginCheck: false },
    emailAndPassword: { enabled: false },
    user: { modelName: 'auth_users' },
    session: { modelName: 'auth_sessions', expiresIn: 60 * DAY_S, updateAge: DAY_S },
    account: { modelName: 'auth_accounts' },
    verification: { modelName: 'auth_verifications' },
    plugins: [
      emailOTP({ otpLength: 6, expiresIn: 600, allowedAttempts: 5, storeOTP: 'hashed', sendVerificationOTP: sendCode }),
      bearer(),
    ],
  })
}

/** @type {ReturnType<typeof makeAuth> | null} */
let _auth = null
export const auth = () => (_auth ??= makeAuth(pool()))
/** For tests: use this instance instead. */
export const setAuth = (a) => void (_auth = a)

/**
 * The signed-in user, or null when there's no valid session (no token, expired, signed out, deleted).
 * @param {Request} req @returns {Promise<{ id: string, email: string } | null>}
 */
export async function sessionUser(req) {
  try {
    const s = await auth().api.getSession({ headers: req.headers })
    return s ? { id: s.user.id, email: s.user.email } : null
  } catch {
    return null
  }
}

/**
 * Serve one of Better Auth's endpoints (the api/auth/ files). Answers 503 when not set up, and limits code requests
 * per IP before Better Auth sees them. A code that couldn't be sent answers 429 `{ code: 'CODE_LIMIT' }` (this email,
 * this IP or the day's sends used up; try later) or 502 `{ code: 'EMAIL_FAILED' }`.
 * @param {Request} req
 */
export async function handle(req) {
  const missing = [...missingAuthConfig(), ...missingDbConfig(), ...missingCodeConfig()]
  if (missing.length) return json({ error: 'accounts not configured', missing }, 503)
  if (redisOn() && new URL(req.url).pathname.endsWith('/send-verification-otp')) {
    const over = await rateLimit('code-ip', clientKey(req), CODE_LIMITS.perIpHour, 3600)
    if (over) return json({ error: 'too many codes', code: 'CODE_LIMIT' }, 429)
  }
  /** @type {{ failed?: 'limit' | 'email' }} */
  const box = {}
  const res = await sending.run(box, () => auth().handler(req))
  if (box.failed === 'limit') return json({ error: 'too many codes', code: 'CODE_LIMIT' }, 429)
  if (box.failed) return json({ error: 'email failed', code: 'EMAIL_FAILED' }, 502)
  return res
}

/** SQL that removes the user from the auth tables, for the account delete's transaction. */
export const authDeletes = (sql, userId) => [
  sql`delete from auth_sessions where "userId" = ${userId}`,
  sql`delete from auth_accounts where "userId" = ${userId}`,
  sql`delete from auth_users where id = ${userId}`,
]
