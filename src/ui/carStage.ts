import { BRAND } from './colors.ts'

/** Where the parked car stands against its move time: calm, the last 45 minutes (due), or past it (late). */
export type Stage = 'calm' | 'due' | 'late'

/** From this many minutes before the move time, the move is the thing to do. */
export const DUE_MINUTES = 45

export function carStage(deadline: Date | null | undefined, now: number): Stage {
  const minutesLeft = deadline ? (deadline.getTime() - now) / 60_000 : Infinity
  return minutesLeft <= 0 ? 'late' : minutesLeft <= DUE_MINUTES ? 'due' : 'calm'
}

/** The car's side on a map, in its stage's color: the parked card's mini map and the full map (DODGER-237). */
export const CAR_CURB_COLOR: Record<Stage, string> = { calm: BRAND.legal, due: BRAND.warning, late: BRAND.sweep }
