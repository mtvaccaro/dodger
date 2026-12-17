import { useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import type { BlockFace } from '../engine/types.ts'
import type { WalkInfo } from '../engine/zones.ts'
import { fmtRule, fmtRunway, fmtWalk, fmtWhen } from './format.ts'
import { deadlineFor, parkCar } from './parkActions.ts'

type Props = {
  face: BlockFace | null
  point: LngLat | null
  alongM: number | undefined
  walk: WalkInfo | undefined
  locating: boolean
  /** The spot's score from the drive, if this block was a stop on it. */
  routeScore?: number
  onCancel: () => void
  onDone: () => void
}

/** Confirm the block the car is on, optionally attach a sign photo, and save. */
export function ParkFlow({ face, point, alongM, walk, locating, routeScore, onCancel, onDone }: Props) {
  const [photo, setPhoto] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const preview = face ? deadlineFor(face, new Date(openedAt), undefined, alongM) : null

  if (!face || !point)
    return (
      <>
        <h2>Where's the car?</h2>
        <p className="hint">{locating ? 'Finding you…' : 'Tap the block your car is on.'}</p>
        <button onClick={onCancel}>Cancel</button>
      </>
    )

  const save = async () => {
    setSaving(true)
    await parkCar(face, point, alongM, walk, photo ?? undefined, routeScore)
    onDone()
  }

  return (
    <>
      <h2>Parked on {face.name}</h2>
      <p className="hint">
        {face.from} → {face.to} · {face.side === 'L' ? 'left' : 'right'} curb{walk ? ` · ${fmtWalk(walk.minutes)}` : ''}
      </p>
      {face.disqualified && face.disqualified !== 'noData' && (
        <p className="warn">Dodger thinks this curb isn't legal parking ({face.disqualified}). Check the signs.</p>
      )}
      {face.disqualified === 'noData' && (
        <p className="warn">No sign data for this curb. Check the signs; no deadline will be set.</p>
      )}
      {preview && !face.disqualified && (
        <p>
          Move by <b>{fmtWhen(preview.deadline)}</b>
          {preview.deadline && ` · ${fmtRunway((preview.deadline.getTime() - openedAt) / 3600_000)} from now`}
        </p>
      )}
      {face.rules.some((r) => r.spans) && (
        <p className="hint">
          Part of this curb has{' '}
          {face.rules
            .filter((r) => r.spans)
            .map(fmtRule)
            .join('; ')}
          . Tap exactly where the car is.
        </p>
      )}
      <p className="hint">Not right? Tap the correct block on the map.</p>
      <label className="field">
        Photo of the sign pole (optional)
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
      </label>
      <div className="row">
        <button onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={saving} onClick={save}>
          {saving ? 'Saving…' : 'Save spot'}
        </button>
      </div>
    </>
  )
}
