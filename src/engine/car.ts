export type CarSize = 'compact' | 'sedan' | 'suv'

/** Curb needed to parallel park: car length plus about 1.5 m to maneuver. */
export const CAR_CURB_M: Record<CarSize, number> = { compact: 5.8, sedan: 6.4, suv: 7.0 }

export const CAR_LABEL: Record<CarSize, string> = { compact: 'Compact', sedan: 'Sedan', suv: 'SUV' }
