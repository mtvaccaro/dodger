import { describe, expect, it } from 'vitest'
import { FREE_SAVES, cohortFor, gateFor } from '../src/ui/accountGate.ts'

const base = { available: true, status: 'signed-out' as const, cohort: 'new' as const, softAsked: false }

describe('the account ask at Save spot', () => {
  it('one free save, set in one place', () => expect(FREE_SAVES).toBe(1))

  it('the first spot saves with no ask at all', () => {
    expect(gateFor({ ...base, saves: 1 })).toBe('none')
  })

  it('from the next save, a signed-out phone hits the wall', () => {
    expect(gateFor({ ...base, saves: 2 })).toBe('wall')
    expect(gateFor({ ...base, saves: 9 })).toBe('wall')
  })

  it('FREE_SAVES moves the line', () => {
    expect(gateFor({ ...base, saves: 3, free: 3 })).toBe('none')
    expect(gateFor({ ...base, saves: 4, free: 3 })).toBe('wall')
  })

  it('a beta phone gets the soft ask once, then the wall', () => {
    expect(gateFor({ ...base, cohort: 'beta', saves: 5 })).toBe('soft')
    expect(gateFor({ ...base, cohort: 'beta', saves: 6, softAsked: true })).toBe('wall')
  })

  it('never blocks when the server offers no accounts, or when signed in or with a sign-in that ended', () => {
    expect(gateFor({ ...base, saves: 5, available: false })).toBe('none')
    expect(gateFor({ ...base, saves: 5, status: 'signed-in' })).toBe('none')
    expect(gateFor({ ...base, saves: 5, status: 'expired' })).toBe('none')
  })

  it('beta means onboarded or with spots saved before this version ran', () => {
    expect(cohortFor({ onboarded: false, saves: 0 })).toBe('new')
    expect(cohortFor({ onboarded: true, saves: 0 })).toBe('beta')
    expect(cohortFor({ onboarded: false, saves: 2 })).toBe('beta')
  })
})
