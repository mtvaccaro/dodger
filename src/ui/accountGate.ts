/**
 * When Dodger asks for an account (Matt, 2026-12-21): a free day, then a free account. For FREE_TRIAL_HOURS from the
 * first launch on a phone, everything works signed out with no asks. After that, a signed-out phone needs the free
 * account to build a route (Find a spot), start a drive or save a spot: the wall, with no Not now (its Back only
 * cancels that action). The parked card, its move time, Moved the car, reminders already set, Stats and You never ask.
 *
 * Phones in use before this shipped (beta) get one ask with Not now first, and their day starts when they dismiss it.
 * When the server doesn't offer accounts, nothing is ever blocked. This is a deliberate exception to "every ask has a
 * way out" (CLAUDE.md, product-marketing-context.md). Pure, so the rule can be tested without a browser; account.ts
 * feeds it the live state.
 */

/** How long a phone can use Dodger without an account. */
export const FREE_TRIAL_HOURS = 24

export type AccountStep = 'none' | 'soft' | 'wall'
export type Cohort = 'new' | 'beta'
/** What the person was doing when the account was asked for. */
export type GateTrigger = 'route' | 'drive' | 'save'

export function gateFor(s: {
  available: boolean
  status: 'signed-out' | 'signed-in' | 'expired'
  cohort: Cohort
  softAsked: boolean
  /** When this phone's free day started (ms), or null before it has. */
  firstUsedAt: number | null
  now: number
  trialHours?: number
}): AccountStep {
  if (!s.available || s.status !== 'signed-out') return 'none'
  if (s.cohort === 'beta' && !s.softAsked) return 'soft'
  if (s.firstUsedAt == null) return 'none'
  return s.now - s.firstUsedAt >= (s.trialHours ?? FREE_TRIAL_HOURS) * 3_600_000 ? 'wall' : 'none'
}

/** A phone already in use when this version first ran: onboarded, or with a spot or moves saved. */
export const cohortFor = (s: { onboarded: boolean; saves: number }): Cohort =>
  s.onboarded || s.saves > 0 ? 'beta' : 'new'
