/**
 * When Save spot asks for an account (Matt, 2026-12-21). The first FREE_SAVES spots on a phone save with no ask.
 * From the next one on, a signed-out phone has to sign in (the wall: no Not now). Phones that were already in use
 * before this shipped (beta) get the old ask once, with Not now, and the wall from their next save. When the server
 * doesn't offer accounts, nothing is ever blocked.
 *
 * This is a deliberate exception to "every ask has a way out" (CLAUDE.md, product-marketing-context.md). Pure, so
 * the rule can be tested without a browser; account.ts feeds it the live state.
 */

/** Spots a phone can save before it needs an account. Try 1, 2 or 3. */
export const FREE_SAVES = 1

export type AccountStep = 'none' | 'soft' | 'wall'
export type Cohort = 'new' | 'beta'

export function gateFor(s: {
  available: boolean
  status: 'signed-out' | 'signed-in' | 'expired'
  /** Spots saved on this phone, counting the one just saved. */
  saves: number
  cohort: Cohort
  softAsked: boolean
  free?: number
}): AccountStep {
  if (!s.available || s.status !== 'signed-out') return 'none'
  if (s.saves <= (s.free ?? FREE_SAVES)) return 'none'
  if (s.cohort === 'beta' && !s.softAsked) return 'soft'
  return 'wall'
}

/** A phone already in use when this version first ran: onboarded, or with a spot or moves saved. */
export const cohortFor = (s: { onboarded: boolean; saves: number }): Cohort =>
  s.onboarded || s.saves > 0 ? 'beta' : 'new'
