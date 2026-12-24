import { Check, RotateCcw, Share, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Button } from './Button.tsx'
import { createPortal } from 'react-dom'
import { earnsVictoryLap, type Lap } from '../engine/lap.ts'
import type { Dataset } from '../engine/types.ts'
import type { ParkedCar } from '../store/parking.ts'
import { track } from './analytics.ts'
import { fmtWhen, fmtWhenShort, shortStreet as short } from './format.ts'
import { headline, lapScene, SCORE_DELAY, SCORE_MS, scoreAt, scoreEvents, type SoundEvent } from './lapScene.ts'
import { lapAudio, lapSoundOn, scheduleLap, setLapSoundOn, unlockLapSound } from './lapSound.ts'
import { makeLapVideo } from './lapVideo.ts'

/**
 * The Victory Lap: right after saving a spot from a drive, a card over the page replays the drive on a small map
 * (drawn by lapScene.ts), then the score counts up with how long the car is good for, the search time and the walk.
 *
 * From the moment the car lands, a private video of it is made in the background (lapVideo.ts), so Share can hand it
 * straight to the share sheet. A search of 25 minutes or more gets no lap at all, just a plain note (ParkedNote).
 *
 * 5–8 s; a tap skips to the end, Done or a tap outside closes it; reduced motion skips straight to the end.
 */

type Props = { lap: Lap; car: ParkedCar; ds: Dataset | null; onDone: () => void }

const LAP_COUNT = 'dodger.lapCount'
/** How many laps or notes this device has shown, this one included, for `lap_index`. */
function nextLapIndex(): number {
  try {
    const n = (Number(localStorage.getItem(LAP_COUNT)) || 0) + 1
    localStorage.setItem(LAP_COUNT, String(n))
    return n
  } catch {
    return 0
  }
}

type Video = { k: number; file: File | null; failed: boolean }

export function VictoryLap({ onDone, ...props }: Props) {
  const kind = earnsVictoryLap(props.car.searchMinutes) ? 'lap' : 'note'
  const opened = useRef(0)
  const skipped = useRef(false)
  useEffect(() => {
    // Once per card, StrictMode's second run included.
    if (opened.current) return
    opened.current = performance.now()
    const autoplay =
      kind === 'lap' && props.lap.line.length >= 2 && !matchMedia('(prefers-reduced-motion: reduce)').matches
    track('lap_shown', { kind, lap_index: nextLapIndex(), autoplay })
  }, [kind, props.lap])
  const close = useCallback(() => {
    track('lap_closed', {
      kind,
      seconds_open: Math.round((performance.now() - opened.current) / 1000),
      skipped: skipped.current,
    })
    onDone()
  }, [kind, onDone])
  return kind === 'lap' ? (
    <LapCard {...props} onDone={close} onSkip={() => (skipped.current = true)} />
  ) : (
    <ParkedNote car={props.car} onDone={close} />
  )
}

/** After a long search: no replay, no score, no sound. Where you stand, and Done. */
function ParkedNote({ car, onDone }: { car: ParkedCar; onDone: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onDone()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [onDone])
  return createPortal(
    <div className="lap-backdrop" onClick={onDone} role="dialog" aria-modal="true" aria-label="Parked">
      <div className="lap lap-note" onClick={(e) => e.stopPropagation()}>
        <div className="lap-note-check" aria-hidden>
          <Check size={22} strokeWidth={3} />
        </div>
        <h2>You’re parked</h2>
        <p className="hint">{car.place.split(', ')[0]}</p>
        <dl className="lap-note-facts">
          <div>
            <dt>Good until</dt>
            <dd>{car.deadline ? fmtWhen(car.deadline) : car.noSweep ? 'No sweeping' : '45+ days'}</dd>
          </div>
          <div>
            <dt>Walk home</dt>
            <dd>{Math.max(1, Math.round(car.walkMinutes))} min</dd>
          </div>
        </dl>
        <Button variant="primary" size="lg" block onClick={onDone}>
          Done
        </Button>
      </div>
    </div>,
    document.body,
  )
}

function LapCard({ lap, car, ds, onDone, onSkip }: Props & { onSkip: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // Nothing to replay (parked right where the drive began): start on the result instead of waiting for a drive that
  // never lands.
  const empty = lap.line.length < 2
  const [phase, setPhase] = useState<'drive' | 'done' | 'still'>(empty ? 'still' : 'drive')
  const [blocks, setBlocks] = useState(0)
  const [run, setRun] = useState(0)
  const [shown, setShown] = useState(() => (empty ? (car.score ?? 0) : 0))
  const [sound, setSound] = useState(lapSoundOn)
  const [video, setVideo] = useState<Video | null>(null)
  const [wantShare, setWantShare] = useState(false)
  const skip = useRef(() => {})
  const silence = useRef(() => {})
  const onSkipRef = useRef(onSkip)
  useEffect(() => {
    onSkipRef.current = onSkip
  }, [onSkip])
  const reduce = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const target = car.score ?? 0

  useEffect(() => {
    const c = canvas.current
    if (!c || empty) return
    const dpr = Math.min(devicePixelRatio, 2)
    const W = c.clientWidth
    const H = c.clientHeight
    c.width = W * dpr
    c.height = H * dpr
    const g = c.getContext('2d')!
    // The finished lap is framed in the top part of the card; the results slide up over the rest.
    const scene = lapScene(lap, ds, W, H, H * 0.46, { delay: reduce || run ? 250 : 700, reduce })
    const events: SoundEvent[] = [
      ...scene.events,
      ...scoreEvents(target).map((at, i, all) => ({
        at: scene.landAt + at,
        kind: 'score' as const,
        v: i / all.length,
      })),
    ]
    let start = performance.now()
    let raf = 0
    let blockCount = -1
    let landed = false
    const playFrom = (from: number) => {
      silence.current()
      silence.current = () => {}
      const a = lapAudio()
      if (a && lapSoundOn()) silence.current = scheduleLap(events, from, a)
    }
    playFrom(0)
    skip.current = () => {
      const t = performance.now() - start
      if (t >= scene.landAt) return
      onSkipRef.current()
      start = performance.now() - scene.landAt
      playFrom(scene.landAt)
    }
    setPhase('drive')

    const frame = (now: number) => {
      const t = now - start
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, W, H)
      scene.draw(g, t)
      const n = scene.blocksAt(t)
      if (n !== blockCount) {
        if (blockCount >= 0 && t < scene.landAt) navigator.vibrate?.(6)
        blockCount = n
        setBlocks(n)
      }
      if (t >= scene.landAt && !landed) {
        landed = true
        navigator.vibrate?.([12, 50, 24])
        setPhase('done')
      }
      const since = t - scene.landAt
      if (since >= 0 && since < SCORE_DELAY + SCORE_MS + 50) setShown(scoreAt(target, since))
      if (t < scene.doneAt) raf = requestAnimationFrame(frame)
      else setPhase('still')
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      silence.current()
    }
  }, [lap, ds, reduce, run, target, empty])

  // Once the car lands, make the shareable video in the background, so Share is ready by the time you've read the card.
  // It keeps going as the card settles or replays, and stops only when the card closes.
  const recording = useRef<AbortController | null>(null)
  useEffect(() => () => recording.current?.abort(), [])
  useEffect(() => {
    if (phase === 'drive' || recording.current) return
    const abort = (recording.current = new AbortController())
    let lastK = 0
    makeLapVideo(lap, ds, car, {
      signal: abort.signal,
      onProgress: (k) => {
        if (k - lastK < 0.02) return
        lastK = k
        setVideo((v) => ({ file: null, failed: false, ...v, k }))
      },
    })
      .then((file) => !abort.signal.aborted && setVideo({ k: 1, file, failed: !file }))
      .catch(() => !abort.signal.aborted && setVideo({ k: 1, file: null, failed: true }))
  }, [phase, lap, ds, car])

  const done = phase !== 'drive'

  // Esc closes once the lap has finished; before that it skips to the end.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (done) onDone()
      else skip.current()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [done, onDone])

  const share = async () => {
    const file = video?.file
    // Sharing needs a fresh tap, so if the video isn't ready this tap only asks for it; the button then says when.
    if (!file) return setWantShare(true)
    const when = car.deadline ? ` Good until ${fmtWhen(car.deadline)}.` : ''
    const took = car.searchMinutes ? ` in ${car.searchMinutes} min` : ''
    const text = `Parked${took} with Dodger.${when} ${location.origin}/`
    track('lap_shared', { format: file.type.startsWith('video') ? 'video' : 'still' })
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text }).catch(() => {})
    else {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(file)
      a.download = file.name
      a.click()
    }
  }

  const [street, ...rest] = car.place.split(', ')
  const place = `${short(street)}${rest.length ? ` · ${short(rest.join(', ').replace(/ \((left|right) (curb|side)\)$/, ''))}` : ''}`
  const RING = 2 * Math.PI * 30
  const ready = !!video?.file
  const making = wantShare && !ready && !video?.failed

  return createPortal(
    <div
      className="lap-backdrop"
      onClick={() => (done ? onDone() : skip.current())}
      role="dialog"
      aria-modal="true"
      aria-label="Victory Lap"
    >
      <div
        className={`lap ${done ? 'landed' : ''}`}
        onClick={(e) => {
          e.stopPropagation()
          skip.current()
        }}
      >
        <div className="lap-top">
          <span className="lap-title">Victory Lap</span>
          <span className="lap-count">
            <b key={blocks}>{blocks}</b> {blocks === 1 ? 'block' : 'blocks'}
          </span>
          <Button
            variant="icon"
            aria-label={sound ? 'Mute' : 'Unmute'}
            onClick={(e) => {
              e.stopPropagation()
              setLapSoundOn(!sound)
              setSound(!sound)
              if (sound) silence.current()
              else unlockLapSound()
            }}
          >
            {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </Button>
        </div>
        <canvas ref={canvas} className="lap-canvas" />
        <div className={`lap-body ${done ? 'in' : ''}`} aria-hidden={!done}>
          <div className="lap-hero">
            {car.score != null && (
              <div className="lap-score" aria-label={`Score ${(target / 10).toFixed(1)} out of 10`}>
                <svg viewBox="0 0 72 72" aria-hidden>
                  <circle cx="36" cy="36" r="30" className="lap-ring-bg" />
                  <circle
                    cx="36"
                    cy="36"
                    r="30"
                    className="lap-ring"
                    strokeDasharray={RING}
                    strokeDashoffset={RING * (1 - shown / 100)}
                  />
                </svg>
                <b>{(shown / 10).toFixed(1)}</b>
              </div>
            )}
            <div>
              <h2>{headline(car.score, car.searchMinutes)}</h2>
              <p className="hint">{place}</p>
            </div>
          </div>
          <div className="lap-facts">
            <div>
              <b>{fmtWhenShort(car.deadline)}</b>
              <span>good until</span>
            </div>
            {car.searchMinutes == null ? (
              <div>
                <b>
                  {lap.blocks} {lap.blocks === 1 ? 'block' : 'blocks'}
                </b>
                <span>checked</span>
              </div>
            ) : (
              <div>
                <b>{car.searchMinutes} min</b>
                <span>to find it</span>
              </div>
            )}
            <div>
              <b>{Math.max(1, Math.round(car.walkMinutes))} min</b>
              <span>walk home</span>
            </div>
          </div>
          <div className="lap-actions">
            <Button
              variant="secondary"
              className="btn-square"
              onClick={() => {
                track('lap_replayed', { surface: 'lap' })
                setRun((n) => n + 1)
              }}
              aria-label="Replay"
            >
              <RotateCcw size={18} />
            </Button>
            <button
              className={`lap-share ${wantShare ? 'wide' : ''} ${wantShare && ready ? 'ready' : ''} ${making ? 'making' : ''}`}
              onClick={share}
              aria-label="Share"
              style={making ? ({ '--k': `${Math.round((video?.k ?? 0) * 100)}%` } as CSSProperties) : undefined}
            >
              <Share size={18} />
              {making && <span>Making video…</span>}
              {wantShare && ready && (
                <span>{video?.file?.type.startsWith('video') ? 'Share video' : 'Share image'}</span>
              )}
              {wantShare && video?.failed && <span>Couldn't make it</span>}
            </button>
            <Button variant="primary" className="lap-done" onClick={onDone}>
              Done
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
