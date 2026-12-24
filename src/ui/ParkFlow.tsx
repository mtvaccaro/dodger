import { Callout } from './Callout.tsx'
import { requireAccount } from './account.ts'
import { Camera, Check, FileQuestion, TriangleAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import type { BlockFace } from '../engine/types.ts'
import type { WalkInfo } from '../engine/zones.ts'
import { NO_SWEEP_LINE, REASON_LABEL, blockSpan, fmtPast, fmtRule, fmtRunway, fmtWalk, fmtWhen } from './format.ts'
import { correctCar, deadlineFor, parkCar } from './parkActions.ts'
import { unlockLapSound } from './lapSound.ts'
import { usePrefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { sendSignPhoto } from './signPhotoUpload.ts'

type Props = {
  face: BlockFace | null
  point: LngLat | null
  alongM: number | undefined
  walk: WalkInfo | undefined
  locating: boolean
  /** The streets where the car was tapped or found are still loading (src/ui/dataset.ts). */
  loading?: boolean
  /** The spot's score from the drive, if this block was a stop on it. */
  routeScore?: number
  /** When the drive that found this spot started (ms), to time the search. */
  searchStartedAt?: number | null
  /** Both curbs of this block, with a compass label ("north"), for the driver to say which one the car is on. */
  sides?: { face: BlockFace; label: string }[]
  /** The driver picked a curb. */
  onSide?: (faceId: string) => void
  /** Not here?: pick the block again on the map. */
  onMove: () => void
  /** Waiting for that tap. */
  moving?: boolean
  onCancel: () => void
  onDone: () => void
  /**
   * Dodger noticed a likely park and is asking about it: during the drive (`later` false), or on opening the app
   * after a drive that never ended in Save spot. `since`: when the car stopped, saved as when you parked.
   */
  guess?: { since: Date; later: boolean }
  /** Before a block is picked: a heading in place of "Where’s the car?", and more ways to find it (search, a note). */
  pickTitle?: string
  pickExtra?: ReactNode
  /** Show `pickExtra` above the "Tap the block" line, with this line in its place (My car is somewhere else). */
  pickHint?: string
  /** The Cancel button's label, when it means something else (Back to the route review). */
  cancelLabel?: string
  /** My car is somewhere else: Save spot moves the saved car to this block (correctCar), the same stay, not a move. */
  correct?: boolean
}

/** Confirm the block the car is on, optionally attach a sign photo, and save. */
export function ParkFlow({
  face,
  point,
  alongM,
  walk,
  locating,
  loading,
  routeScore,
  searchStartedAt,
  sides = [],
  onSide,
  onMove,
  moving,
  onCancel,
  onDone,
  guess,
  pickTitle,
  pickExtra,
  pickHint,
  cancelLabel: cancelAs,
  correct,
}: Props) {
  const [photo, setPhoto] = useState<File | null>(null)
  // Sending the sign photo to Dodger is opt-in; the answer is kept for this phone (also in You → Privacy).
  const share = usePrefs((s) => s.signPhotoShare)
  // GPS can't tell one side of a street from the other, and each side has its own rules, so the driver says which
  // one. A tap on another block on the map asks again.
  const [picked, setPicked] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const preview = face ? deadlineFor(face, new Date(openedAt), undefined, alongM) : null

  const cancelLabel = guess ? (guess.later ? 'Not parked' : 'Still driving') : (cancelAs ?? 'Cancel')
  if (!face || !point || moving)
    return (
      <>
        <h2>
          {guess && !moving
            ? guess.later
              ? `Did you park around ${fmtPast(guess.since)}?`
              : 'Did you park?'
            : (pickTitle ?? 'Where’s the car?')}
        </h2>
        {pickHint != null && pickExtra}
        <p className="hint">
          {locating
            ? 'Finding you…'
            : loading
              ? 'Loading streets…'
              : guess && !moving
                ? 'Your phone was last at the pin. Tap the block your car is on.'
                : (pickHint ?? 'Tap the block your car is on.')}
        </p>
        {pickHint == null && pickExtra}
        <button onClick={onCancel}>{moving ? 'Back' : cancelLabel}</button>
      </>
    )

  const choices = sides.length > 1 ? sides : []
  const confirmed = !choices.length || picked === face.id
  const save = async () => {
    // The Victory Lap plays sound after the save; iOS only allows starting audio from this tap.
    unlockLapSound()
    // Past the free day, signed out: saving needs the free account (accountGate.ts). Back leaves this sheet as it was.
    if (!(await requireAccount('save'))) return
    setSaving(true)
    // A search over two hours means the drive was left open, not that it took that long.
    const took = searchStartedAt ? (Date.now() - searchStartedAt) / 60_000 : null
    const searchMinutes = took != null && took <= MAX_SEARCH_MIN ? Math.max(1, Math.round(took)) : undefined
    if (correct) await correctCar(face, point, alongM, walk, photo ?? undefined)
    else await parkCar(face, point, alongM, walk, photo ?? undefined, routeScore, searchMinutes, guess?.since)
    // In the background: the spot is saved whether or not the photo gets through.
    if (photo && usePrefs.getState().signPhotoShare) void sendSignPhoto(photo, face, new Date())
    onDone()
  }

  return (
    <>
      <div className="card-head">
        <div>
          <h2>{guess ? `${guess.later ? 'Did you park' : 'Parked'} on ${face.name}?` : face.name}</h2>
          <p className="hint">
            {blockSpan(face)}
            {guess?.later ? ` · around ${fmtPast(guess.since)}` : walk ? ` · ${fmtWalk(walk.minutes)}` : ''}
          </p>
        </div>
      </div>
      {choices.length > 0 && (
        <div className="side-pick" role="radiogroup" aria-label="Which side did you park on?">
          <p className="side-ask">Which side did you park on?</p>
          <div className="side-pick-row">
            {choices.map(({ face: f, label }) => {
              const until = f.disqualified ? null : deadlineFor(f, new Date(openedAt), undefined, alongM).deadline
              return (
                <button
                  key={f.id}
                  role="radio"
                  aria-checked={picked === f.id && face.id === f.id}
                  className={picked === f.id && face.id === f.id ? 'on' : ''}
                  onClick={() => {
                    setPicked(f.id)
                    onSide?.(f.id)
                  }}
                >
                  <b>{capitalize(label)} side</b>
                  <span>
                    {f.disqualified
                      ? REASON_LABEL[f.disqualified]
                      : until
                        ? `Move by ${fmtWhen(until)}`
                        : f.noSweep
                          ? NO_SWEEP_LINE
                          : 'No sweeping in the next 45 days'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
      {confirmed && face.disqualified && face.disqualified !== 'noData' && face.disqualified !== 'notParking' && (
        <Callout tone="alert" icon={TriangleAlert} title="Parking here may not be legal">
          Dodger has it as {REASON_LABEL[face.disqualified].toLowerCase()}. Check the signs before you leave the car.
        </Callout>
      )}
      {confirmed && face.disqualified === 'notParking' && (
        <Callout tone="alert" icon={TriangleAlert} title="Parking here may not be legal">
          No signs on file, and it may not be a parking spot. Dodger won’t set a move time or remind you.
        </Callout>
      )}
      {confirmed && face.disqualified === 'noData' && (
        <Callout tone="warn" icon={FileQuestion} title={`${REASON_LABEL.noData} for this side`}>
          Check the sign before you leave the car. Dodger can’t set a move time here, so there are no reminders.
        </Callout>
      )}
      {preview && !face.disqualified && !choices.length && !(face.noSweep && !preview.deadline) && (
        <dl className="countdown-facts flat">
          <div>
            <dt>Move in</dt>
            <dd>{preview.deadline ? fmtRunway((preview.deadline.getTime() - openedAt) / 3600_000) : '45+ days'}</dd>
          </div>
          <div>
            <dt>Move by</dt>
            <dd>{preview.deadline ? fmtWhen(preview.deadline) : '—'}</dd>
          </div>
        </dl>
      )}
      {!choices.length && face.noSweep && !preview?.deadline && <p className="hint">{NO_SWEEP_LINE}.</p>}
      {face.rules.some((r) => r.spans) && (
        <p className="hint">
          Some of this block has other rules:{' '}
          {face.rules
            .filter((r) => r.spans)
            .map(fmtRule)
            .join('; ')}
          . Check the sign by your car.
        </p>
      )}
      <div className="park-check">
        <p className="hint small">
          <b>Always check the posted sign.</b>
        </p>
        <button className="ghost small" onClick={onMove}>
          Not here?
        </button>
      </div>
      <label className="photo-btn">
        {photo ? <Check size={18} /> : <Camera size={18} />}
        {photo ? 'Sign photo added' : 'Add a photo of the sign'}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
      </label>
      {photo && (
        <div className="toggle-group">
          <label className="toggle">
            <input
              type="checkbox"
              checked={share}
              onChange={(e) => {
                usePrefs.getState().set({ signPhotoShare: e.target.checked })
                track('sign_photo_share_changed', { on: e.target.checked, surface: 'save_spot' })
              }}
            />
            <span className="toggle-text">
              <b>Send this photo to Dodger</b>
              <small>We check it against our sign data</small>
            </span>
          </label>
        </div>
      )}
      <div className="row">
        <button onClick={onCancel}>{cancelLabel}</button>
        <button className="primary" disabled={saving || !confirmed} onClick={save}>
          {saving ? 'Saving…' : 'Save spot'}
        </button>
      </div>
    </>
  )
}

const MAX_SEARCH_MIN = 120

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
