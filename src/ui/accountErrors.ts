import { ApiError } from '../store/session.ts'

export const BAD_EMAIL = 'Enter an email address like name@example.com.'

/**
 * The line to show for a failed send or sign-in. Only the server's own verdicts (a bad address, a wrong or expired
 * code) blame what was typed. Anything else (a rejected request, an unexpected status) says it didn't work and comes
 * back as `unexpected`, for account.ts to track.
 */
/**
 * `serverFault`: the failure is on Dodger's side or the network's (offline, code limit, email failed, sign-in off,
 * a rejected request, anything unexpected), not in what was typed. The account wall never holds anyone over one.
 */
export type ErrorLine = {
  line: string
  serverFault: boolean
  unexpected?: { stage: 'send' | 'code'; status: number; code: string | null }
}

export function errorLine(
  e: unknown,
  stage: 'send' | 'code',
): ErrorLine {
  if (!(e instanceof ApiError) || e.status === 0) return { line: 'Couldn’t reach Dodger. Check your connection and try again.', serverFault: true }
  const code = typeof e.body.code === 'string' ? e.body.code : null
  if (code === 'CODE_LIMIT' || e.status === 429) return { line: 'Too many codes sent. Try again in an hour.', serverFault: true }
  if (code === 'EMAIL_FAILED' || e.status === 502) return { line: 'Couldn’t send the email. Try again in a minute.', serverFault: true }
  if (e.status === 503) return { line: 'Sign-in isn’t available right now. Try again later.', serverFault: true }
  if (stage === 'send' && (code === 'INVALID_EMAIL' || code === 'VALIDATION_ERROR')) return { line: BAD_EMAIL, serverFault: false }
  if (stage === 'code') {
    if (code === 'OTP_EXPIRED') return { line: 'That code expired. Send a new one.', serverFault: false }
    if (code === 'TOO_MANY_ATTEMPTS') return { line: 'Too many tries. Send a new code.', serverFault: false }
    if (code === 'INVALID_OTP') return { line: 'That code didn’t work. Check the email, or send a new code.', serverFault: false }
  }
  return {
    line: stage === 'send' ? 'Couldn’t send the code. Try again.' : 'Couldn’t sign you in. Try again.',
    serverFault: true,
    unexpected: { stage, status: e.status, code: code?.slice(0, 40) ?? null },
  }
}
