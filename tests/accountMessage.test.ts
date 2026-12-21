import { describe, expect, it } from 'vitest'
import { errorLine } from '../src/ui/accountErrors.ts'
import { ApiError } from '../src/store/session.ts'

const err = (status: number, code?: string) => new ApiError(status, code ? { code } : {})

describe('sign-in error lines', () => {
  it('only the server’s bad-address verdict blames the email', () => {
    expect(errorLine(err(400, 'INVALID_EMAIL'), 'send').line).toBe('Enter an email address like name@example.com.')
    expect(errorLine(err(400, 'VALIDATION_ERROR'), 'send').line).toBe('Enter an email address like name@example.com.')
  })

  it('a rejected request (the preview’s invalid origin) says the code didn’t send, and is reported for tracking', () => {
    expect(errorLine(err(403, 'INVALID_ORIGIN'), 'send')).toEqual({
      line: 'Couldn’t send the code. Try again.',
      unexpected: { stage: 'send', status: 403, code: 'INVALID_ORIGIN' },
    })
    expect(errorLine(err(500), 'send').unexpected).toEqual({ stage: 'send', status: 500, code: null })
  })

  it('code step: wrong, expired and too many tries keep their lines; anything else is generic', () => {
    expect(errorLine(err(400, 'INVALID_OTP'), 'code')).toEqual({ line: 'That code didn’t work. Check the email, or send a new code.' })
    expect(errorLine(err(400, 'OTP_EXPIRED'), 'code')).toEqual({ line: 'That code expired. Send a new one.' })
    expect(errorLine(err(403, 'TOO_MANY_ATTEMPTS'), 'code')).toEqual({ line: 'Too many tries. Send a new code.' })
    expect(errorLine(err(403, 'INVALID_ORIGIN'), 'code')).toEqual({
      line: 'Couldn’t sign you in. Try again.',
      unexpected: { stage: 'code', status: 403, code: 'INVALID_ORIGIN' },
    })
  })

  it('network, limits and email failures keep their own lines', () => {
    expect(errorLine(new ApiError(0), 'send').line).toBe('Couldn’t reach Dodger. Check your connection and try again.')
    expect(errorLine(err(429, 'CODE_LIMIT'), 'send').line).toBe('Too many codes sent. Try again in an hour.')
    expect(errorLine(err(502, 'EMAIL_FAILED'), 'send').line).toBe('Couldn’t send the email. Try again in a minute.')
  })
})
