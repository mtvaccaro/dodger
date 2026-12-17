import { useMemo } from 'react'
import { computeStats } from '../engine/stats.ts'
import { useParking } from '../store/parking.ts'

export function useStats() {
  const history = useParking((s) => s.history)
  return useMemo(() => computeStats(history), [history])
}
