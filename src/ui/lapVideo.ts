import type { Lap } from '../engine/lap.ts'
import type { Dataset } from '../engine/types.ts'
import type { ParkedCar } from '../store/parking.ts'
import { fmtWhenShort } from './format.ts'
import { easeBack, FONT, headline, lapScene, scoreAt, scoreEvents, YELLOW } from './lapScene.ts'
import { lapAudio, scheduleLap } from './lapSound.ts'

/**
 * The Victory Lap as a video to share: a 1080×1920 (9:16) clip of the same card the app shows, for an Instagram
 * story or a group chat. It plays the lap, lands, then the score counts up and the results rise in, and it holds
 * on the finished card with the Dodger mark and the site.
 *
 * It's the private version: the route's shape on a dot grid, turned to a standard orientation, with no street
 * names, neighborhood or walk home, so a clip of where you parked doesn't show where you parked or live.
 *
 * Recorded in real time from a canvas with MediaRecorder (MP4 on iPhone and recent Chrome, WebM elsewhere), with the
 * sounds sent to the recording rather than the speakers. About 10–12 s to make.
 */

const OUT_W = 1080
const OUT_H = 1920
// The card in CSS px, as in the app at iPhone width; scaled up to fill the frame.
const CARD_W = 343
const TOP = 54
const MAP_H = 560
const S = 960 / CARD_W
const HOLD_MS = 3200

const MIMES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']

export const canRecordLap = () =>
  typeof MediaRecorder !== 'undefined' &&
  typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
  MIMES.some((m) => MediaRecorder.isTypeSupported(m))

type Opts = { signal?: AbortSignal; onProgress?: (k: number) => void }

export async function recordLapVideo(lap: Lap, ds: Dataset | null, car: ParkedCar, opts: Opts): Promise<File | null> {
  const mime = MIMES.find((m) => MediaRecorder.isTypeSupported(m))
  if (!mime || lap.line.length < 2) return null
  const c = document.createElement('canvas')
  c.width = OUT_W
  c.height = OUT_H
  // Safari only captures a canvas that's in the document; keep it off screen.
  c.style.cssText = 'position:fixed;left:-99999px;top:0;width:10px;height:10px;pointer-events:none'
  document.body.append(c)
  const g = c.getContext('2d')!
  const scene = lapScene(lap, ds, CARD_W, MAP_H, MAP_H * 0.46, { delay: 500, private: true })
  const total = scene.landAt + HOLD_MS + 1200
  const score = car.score ?? null
  const scoreTicks = score ? scoreEvents(score).map((at) => scene.landAt + at) : []

  const stream = c.captureStream(30)
  const audio = lapAudio()
  let stopSound = () => {}
  if (audio) {
    const dest = audio.createMediaStreamDestination()
    stopSound = scheduleLap(
      [...scene.events, ...scoreTicks.map((at, i) => ({ at, kind: 'score' as const, v: i / scoreTicks.length }))],
      0,
      audio,
      dest,
    )
    for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr)
  }
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const stopped = new Promise<void>((r) => (rec.onstop = () => r()))

  const start = performance.now()
  rec.start(250)
  await new Promise<void>((resolve) => {
    const frame = () => {
      const t = performance.now() - start
      if (opts.signal?.aborted || t >= total) return resolve()
      drawFrame(g, scene, car, lap, t, score)
      opts.onProgress?.(t / total)
      requestAnimationFrame(frame)
    }
    frame()
  })
  rec.stop()
  stopSound()
  await stopped
  stream.getTracks().forEach((tr) => tr.stop())
  c.remove()
  if (opts.signal?.aborted || !chunks.length) return null
  const type = mime.split(';')[0]
  return new File(chunks, `dodger-victory-lap.${type === 'video/mp4' ? 'mp4' : 'webm'}`, { type })
}

type Scene = ReturnType<typeof lapScene>

function drawFrame(
  g: CanvasRenderingContext2D,
  scene: Scene,
  car: ParkedCar,
  lap: Lap,
  t: number,
  score: number | null,
) {
  const since = t - scene.landAt
  const cardH = TOP + MAP_H
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.fillStyle = '#080d12'
  g.fillRect(0, 0, OUT_W, OUT_H)
  // The card, with the same small thump when the car lands.
  const thump = since < 0 || since > 420 ? 1 : 1 + 0.025 * Math.sin(Math.PI * Math.min(1, since / 420))
  g.translate(OUT_W / 2, OUT_H / 2)
  g.scale(S * thump, S * thump)
  g.translate(-CARD_W / 2, -cardH / 2)
  const card = new Path2D()
  card.roundRect(0, 0, CARD_W, cardH, 28)
  g.fillStyle = '#0f1319'
  g.fill(card)
  g.save()
  g.clip(card)
  // The map.
  g.save()
  g.translate(0, TOP)
  g.beginPath()
  g.rect(0, 0, CARD_W, MAP_H)
  g.clip()
  scene.draw(g, t)
  g.restore()
  // Top bar: title and the block counter, which bumps as it ticks.
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  g.fillStyle = YELLOW
  g.font = `800 20px ${FONT}`
  g.fillText('Victory Lap', 20, 36)
  const n = scene.blocksAt(t)
  const last = scene.blockTimes[n - 1] ?? -1e9
  const bump = 1 + 0.6 * Math.max(0, 1 - (t - last) / 300) ** 2
  g.textAlign = 'right'
  g.fillStyle = '#c1c8d0'
  g.font = `400 15px ${FONT}`
  const word = n === 1 ? ' block' : ' blocks'
  g.fillText(word, CARD_W - 20, 38)
  const ww = g.measureText(word).width
  g.save()
  g.translate(CARD_W - 20 - ww - 7, 36)
  g.scale(bump, bump)
  g.textAlign = 'center'
  g.fillStyle = YELLOW
  g.font = `800 22px ${FONT}`
  g.fillText(String(n), 0, 0)
  g.restore()
  // Results, rising in over the bottom of the map once the car lands.
  if (since >= 0) drawResults(g, car, lap, since, score, cardH)
  g.restore()
  g.strokeStyle = '#ffffff24'
  g.lineWidth = 1
  g.stroke(card)
}

function drawResults(
  g: CanvasRenderingContext2D,
  car: ParkedCar,
  lap: Lap,
  since: number,
  score: number | null,
  cardH: number,
) {
  const pad = 20
  const footH = 44
  const tileH = 56
  const heroH = 72
  const bottom = cardH - pad
  const footY = bottom - footH
  const tilesY = footY - 12 - tileH
  const heroY = tilesY - 16 - heroH
  const fadeTop = heroY - 64
  const grad = g.createLinearGradient(0, fadeTop, 0, fadeTop + 52)
  grad.addColorStop(0, '#0b0b0b00')
  grad.addColorStop(1, '#0b0b0b')
  g.globalAlpha = Math.min(1, since / 250)
  g.fillStyle = grad
  g.fillRect(0, fadeTop, CARD_W, cardH - fadeTop)
  g.globalAlpha = 1
  // Each row rises 14 px and fades in, 120 ms after the one before, like the app's CSS.
  const rise = (i: number, draw: () => void) => {
    const k = Math.min(1, Math.max(0, (since - i * 120) / 500))
    if (!k) return
    g.save()
    g.textAlign = 'left'
    g.textBaseline = 'alphabetic'
    g.globalAlpha = Math.min(1, k * 1.6)
    g.translate(0, 14 * (1 - easeBack(k)))
    draw()
    g.restore()
  }
  rise(0, () => {
    let tx = pad
    if (score != null) {
      const cx = pad + 36
      const cy = heroY + 36
      const v = scoreAt(score, since)
      g.lineWidth = 6
      g.strokeStyle = '#20242b'
      g.beginPath()
      g.arc(cx, cy, 30, 0, Math.PI * 2)
      g.stroke()
      g.strokeStyle = YELLOW
      g.lineCap = 'round'
      g.beginPath()
      g.arc(cx, cy, 30, -Math.PI / 2, -Math.PI / 2 + (v / 100) * Math.PI * 2)
      g.stroke()
      g.fillStyle = '#fff'
      g.font = `700 22px ${FONT}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText((v / 10).toFixed(1), cx, cy + 1)
      tx = pad + 72 + 14
    }
    g.textAlign = 'left'
    g.textBaseline = 'alphabetic'
    g.fillStyle = '#fff'
    g.font = `700 26px ${FONT}`
    g.fillText(headline(car.score, car.searchMinutes), tx, heroY + 38)
    g.fillStyle = '#c1c8d0'
    g.font = `400 14px ${FONT}`
    const sub = `${lap.blocks} ${lap.blocks === 1 ? 'block' : 'blocks'} checked`
    g.fillText(sub, tx, heroY + 60)
  })
  rise(1, () => {
    const facts: [string, string][] = [
      [fmtWhenShort(car.deadline), 'good until'],
      ...(car.searchMinutes != null ? [[`${car.searchMinutes} min`, 'to find it'] as [string, string]] : []),
      [`${lap.blocks} ${lap.blocks === 1 ? 'block' : 'blocks'}`, 'checked'],
    ]
    const gap = 8
    const inner = CARD_W - pad * 2 - gap * (facts.length - 1)
    const fr = [1.45, 1, 1].slice(0, facts.length)
    const sum = fr.reduce((a, b) => a + b, 0)
    let x = pad
    facts.forEach(([v, k], i) => {
      const w = (inner * fr[i]) / sum
      g.fillStyle = '#161b21'
      g.beginPath()
      g.roundRect(x, tilesY, w, tileH, 14)
      g.fill()
      g.fillStyle = '#fff'
      g.font = `700 15px ${FONT}`
      g.fillText(v, x + 12, tilesY + 26)
      g.fillStyle = '#c1c8d0'
      g.font = `400 12px ${FONT}`
      g.fillText(k, x + 12, tilesY + 44)
      x += w + gap
    })
  })
  rise(2, () => {
    // The Dodger mark (src/ui/Logo.tsx), the name and the site.
    g.save()
    g.translate(pad, footY + 6)
    g.fillStyle = YELLOW
    g.beginPath()
    g.roundRect(0, 0, 32, 32, 9)
    g.fill()
    g.fillStyle = '#000'
    g.beginPath()
    g.arc(11, 11.5, 3, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#000'
    g.lineWidth = 3.2
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.stroke(new Path2D('M10 25.5c0-6 12-5.5 12-13.5V8'))
    g.stroke(new Path2D('M17.5 12l4.5-4.5 4.5 4.5'))
    g.restore()
    g.textBaseline = 'middle'
    g.fillStyle = '#fff'
    g.font = `800 18px ${FONT}`
    g.fillText('Dodger', pad + 42, footY + 23)
    g.textAlign = 'right'
    g.fillStyle = '#c1c8d0'
    g.font = `400 13px ${FONT}`
    g.fillText(location.host, CARD_W - pad, footY + 23)
  })
}

/** The finished card as a still image, where video can't be recorded. */
export async function lapStill(lap: Lap, ds: Dataset | null, car: ParkedCar): Promise<File | null> {
  const c = document.createElement('canvas')
  c.width = OUT_W
  c.height = OUT_H
  const scene = lapScene(lap, ds, CARD_W, MAP_H, MAP_H * 0.46, { delay: 0, private: true })
  drawFrame(c.getContext('2d')!, scene, car, lap, scene.landAt + HOLD_MS, car.score ?? null)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
  return blob && new File([blob], 'dodger-victory-lap.png', { type: 'image/png' })
}
