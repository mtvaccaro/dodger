import { describe, expect, it } from 'vitest'
import { FREE_TRIAL_HOURS, cohortFor, gateFor } from '../src/ui/accountGate.ts'

const H = 3_600_000
const now = Date.parse('2027-01-05T12:00:00Z')
const base = {
  available: true,
  status: 'signed-out' as const,
  cohort: 'new' as const,
  softAsked: false,
  firstUsedAt: now,
  now,
}

describe('a free day, then a free account', () => {
  it('one setting: 24 hours', () => expect(FREE_TRIAL_HOURS).toBe(24))

  it('inside the free day nothing is asked', () => {
    expect(gateFor({ ...base, now: now + 1 * H })).toBe('none')
    expect(gateFor({ ...base, now: now + 23.9 * H })).toBe('none')
  })

  it('after it, a signed-out phone hits the wall', () => {
    expect(gateFor({ ...base, now: now + 24 * H })).toBe('wall')
    expect(gateFor({ ...base, now: now + 24 * 30 * H })).toBe('wall')
  })

  it('FREE_TRIAL_HOURS moves the line', () => {
    expect(gateFor({ ...base, now: now + 30 * H, trialHours: 48 })).toBe('none')
    expect(gateFor({ ...base, now: now + 48 * H, trialHours: 48 })).toBe('wall')
  })

  it('a beta phone gets the soft ask first; its day starts when it says Not now', () => {
    expect(gateFor({ ...base, cohort: 'beta', firstUsedAt: null })).toBe('soft')
    expect(gateFor({ ...base, cohort: 'beta', softAsked: true, now: now + 2 * H })).toBe('none')
    expect(gateFor({ ...base, cohort: 'beta', softAsked: true, now: now + 25 * H })).toBe('wall')
  })

  it('a phone whose day hasn’t started isn’t asked', () => {
    expect(gateFor({ ...base, firstUsedAt: null, now: now + 100 * H })).toBe('none')
  })

  it('never blocks when the server offers no accounts, signed in, or with a sign-in that ended', () => {
    const late = now + 48 * H
    expect(gateFor({ ...base, now: late, available: false })).toBe('none')
    expect(gateFor({ ...base, now: late, status: 'signed-in' })).toBe('none')
    expect(gateFor({ ...base, now: late, status: 'expired' })).toBe('none')
  })

  it('beta means onboarded or with spots saved before this version ran', () => {
    expect(cohortFor({ onboarded: false, saves: 0 })).toBe('new')
    expect(cohortFor({ onboarded: true, saves: 0 })).toBe('beta')
    expect(cohortFor({ onboarded: false, saves: 2 })).toBe('beta')
  })
})
