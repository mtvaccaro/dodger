import { useMemo } from 'react'
import { computeStats } from '../engine/stats.ts'
import { useParking } from '../store/parking.ts'

export function useStats() {
  const history = useParking((s) => s.history)
  const car = useParking((s) => s.car)
  return useMemo(() => computeStats(history, new Date(), car), [history, car])
}
