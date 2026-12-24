import { useEffect, useRef, useState } from 'react'
import { markSaid, newVoiceMemory, nextLine, type VoiceInput } from '../engine/voice.ts'
import { say, stopVoice, useVoiceOn } from './voice.ts'

/**
 * Speaks the drive (DODGER-258): on every change of where you are or what the drive card shows, says the most
 * important line due now, if nothing is being said. Off while there's no drive, and stops talking when it ends.
 */
export function useVoiceGuide(v: Omit<VoiceInput, 'now'> | null) {
  const on = useVoiceOn()
  const mem = useRef(newVoiceMemory())
  // Bumped when a line ends, so whatever waited behind it gets its turn.
  const [tick, setTick] = useState(0)
  const live = !!v
  useEffect(() => {
    if (!live) mem.current = newVoiceMemory()
    return () => {
      if (live) stopVoice()
    }
  }, [live])
  useEffect(() => {
    if (!v || !on) return
    const now = new Date()
    const line = nextLine({ ...v, now }, mem.current)
    if (line && say(line.text, () => setTick((k) => k + 1))) markSaid(mem.current, line, now)
    // The parts of the drive that change what's due; steps change with routeId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, tick, v?.routeId, v?.at, v?.progressM, v?.offRoute, v?.rerouting, v?.ended, v?.camera?.key])
}
