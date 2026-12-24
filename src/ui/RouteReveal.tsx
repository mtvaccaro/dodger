import { Ban, Radar, Route as RouteIcon, ScrollText, Trophy, type LucideIcon } from 'lucide-react'
import { unlockVoice } from './voice.ts'
import { markFirstRouteSeen } from './firstRoute.ts'
import type * as maplibregl from 'maplibre-gl'
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from './Button.tsx'
import { ScreenHeader } from './ScreenHeader.tsx'
import { createPortal } from 'react-dom'
import { AT_CAR_M, phoneDistanceFrom } from './location.ts'
import { WaitForCar } from './WaitForCar.tsx'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import type { LeftOut, Route } from '../engine/router.ts'
import { overpassLayers, sliceLine } from '../engine/line.ts'
import { driveSteps } from '../engine/steps.ts'
import type { Dataset } from '../engine/types.ts'
import type { ZoneLimits } from '../engine/zones.ts'
import { BRAND, CANVAS_FONT as FONT, INK, SCORE_COLOR, ZONE_COLOR, alpha } from './colors.ts'
import { faceMidpoint } from './dataset.ts'
import { REASON_LABEL, fmtWhen } from './format.ts'
import { SEARCH_SPEED_MS } from './planner.ts'

/**
 * The route being built, played out on the map itself. Planning takes well under a second, but a drive is a lot to
 * trust a phone with, so for about six seconds (while you get into the car) this shows the real work with the real
 * numbers, over the real streets: every curb's rules read in a ripple out from where you're headed, a sweep out to the
 * edge of your walk, the curbs that won't work flashing red and dropping out, the rest ranked, and the route drawn out
 * of the car. Then the camera settles into the drive, so the moment ends exactly where driving begins. A tap skips it.
 *
 * The first build explains itself: it runs longer, each step says in plain words what it's doing and what the colors
 * mean, and the best blocks say how long they're good for. Later builds keep to the short numbers.
 */

export const REVEAL_MS = 6000
/** The first build, with more to read. */
const EXPLAIN_MS = 10_000
/** The route and the car. */
const YELLOW = BRAND.yellow
/** Blocks that work, ranked: legal green, with the best ones' time tags in its lightest step. */
const RANK = BRAND.legal
const RANK_TAG = SCORE_COLOR[9]
/** The search radius sweeping out from home: the periwinkle secondary, so yellow stays the route's. */
const REACH = ZONE_COLOR.yellow
/** Sweep red, always drawn dashed (brand rule: green and red differ by pattern, not just hue). */
const RED = BRAND.sweep
/** Where each step starts on the timeline (0–1). */
const STEPS = [0, 0.17, 0.36, 0.55, 0.73]
/** The route is drawn by here; the drive takes over the map, and this fades away. */
const HANDOFF = 0.9
/** Curbs this far from where you're headed take part in the ripple. */
const AREA_M = 1300

type Props = {
  map: maplibregl.Map
  ds: Dataset
  zones: ZoneLimits
  /** Where the drive starts: you, the car or home. */
  start: LngLat
  /** Where you'll walk to: home, or the place you picked. */
  target: LngLat
  /** null until the plan is in; the timeline waits at the end of the first step for it. */
  route: Route | null
  /** Ready-made changes offered once the route is drawn, each a request to plan again. */
  changes: RouteChange[]
  /** Planning again after a change: a shorter build. */
  revising?: boolean
  /** Start driving (the drive starts under this as it fades), or one of the changes. */
  onChoose: (choice: RevealChoice) => void
  /** Faded out after Start: take this away. */
  onExit: () => void
  /** The first route build: longer, with plainer step text. */
  explain?: boolean
  /** A route already built (back from Route options): show it drawn, with no build. */
  instant?: boolean
  /** The parked car, when the drive must start there: Start waits until the phone is at it. */
  car?: LngLat | null
}

export type RouteChange = { id: string; label: string; icon: LucideIcon }
/** `from`: Start found you already driving, away from the saved car; plan from there. */
export type RevealChoice = { kind: 'start'; from?: LngLat } | { kind: 'cancel' } | { kind: 'change'; id: string }

type Face = { id: string; pts: LngLat[]; left: boolean; d: number; noSweep?: boolean }

/** How long a block is good for, short enough for a tag on the map. */
const goodFor = (h: number, noSweep?: boolean) =>
  noSweep
    ? 'No sweeping'
    : !isFinite(h)
      ? 'Good for 45+ days'
      : h >= 48
        ? `Good for ${Math.floor(h / 24)}d`
        : `Good for ${Math.max(1, Math.round(h))}h`

const REASON: Record<LeftOut['why'], string> = {
  noParking: 'No parking',
  tooShort: 'Too short',
  far: 'Too far',
  until: 'Short stay',
  painted: 'You ruled it out',
  checked: 'Checked',
}
// Dev only: `?norules=route` shows the route review as if no block within the walk could be offered, to see how it
// names the blocks left out for having no rules on file.
const devEmpty = import.meta.env.DEV && new URLSearchParams(location.search).get('norules') === 'route'

/** Why a block is out, as its map tag says it: a side with no rules on file or not meant for parking says that, not "No parking". */
const reasonOf = (w: LeftOut) =>
  w.why === 'noParking' && (w.rule === 'noData' || w.rule === 'notParking') ? REASON_LABEL[w.rule] : REASON[w.why]
const STEP_ICON: LucideIcon[] = [ScrollText, Radar, Ban, Trophy, RouteIcon]

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const easeOut = (t: number) => 1 - (1 - t) ** 3
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
/** 0 → 1 → 0 around t0, w wide on each side. */
const bump = (p: number, t0: number, w: number) => Math.max(0, 1 - Math.abs(p - t0) / w)
const ph = (p: number, a: number, b: number) => clamp01((p - a) / (b - a))

export function RouteReveal({
  map,
  ds,
  zones,
  start,
  target,
  route,
  changes,
  revising,
  onChoose,
  onExit,
  explain,
  instant,
  car,
}: Props) {
  const reduce = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  // Reduced motion still leaves time to read the first build's steps.
  const total = explain ? (reduce ? 5000 : EXPLAIN_MS) : reduce ? 1800 : revising ? 3200 : REVEAL_MS
  /** The route is drawn and held for a look, until Start or a change. */
  const [review, setReview] = useState(!!instant)
  const started = useRef(false)
  /** Start found the phone away from the car: wait for it there. */
  const [waiting, setWaiting] = useState(false)
  const [checking, setChecking] = useState(false)
  const beginDrive = (from?: LngLat) => {
    if (started.current) return
    started.current = true
    onChoose({ kind: 'start', from })
  }
  const checkThenStart = async () => {
    if (!car) return beginDrive()
    setChecking(true)
    const m = await phoneDistanceFrom(car)
    setChecking(false)
    if (m != null && m > AT_CAR_M) setWaiting(true)
    else beginDrive()
  }
  const [k, setK] = useState(0)
  const skip = useRef(!!instant)
  const card = useRef<HTMLDivElement>(null)

  // Every curb near where you're headed, with its distance from there, for the ripple.
  const faces = useMemo<Face[]>(
    () =>
      ds.blockFaces.flatMap((f) => {
        const d = haversineMeters(faceMidpoint(ds, f.segment), target)
        if (d > AREA_M) return []
        return [
          {
            id: f.id,
            pts: ds.segments[f.segment].nodes.map((n) => ds.nodes[n]),
            left: f.side === 'L',
            d,
            noSweep: f.noSweep,
          },
        ]
      }),
    [ds, target],
  )

  // What the plan looked at, kept and ruled out, from the route once it's in.
  const plan = useMemo(() => {
    if (!route) return null
    const byId = new Map(faces.map((f) => [f.id, f]))
    const kept = [...route.stops]
      .sort((a, b) => a.bucket - b.bucket || b.runwayHours - a.runwayHours)
      .map((s) => byId.get(s.faceId))
      .filter((f) => !!f)
    const why = Object.entries(route.leftOut ?? {}).filter(([, w]) => w.why !== 'checked')
    const ruled = why
      .map(([id, w]) => ({ face: byId.get(id), why: reasonOf(w) }))
      .filter((r): r is { face: Face; why: string } => !!r.face)
      .sort((a, b) => a.face.d - b.face.d)
    // A few ruled-out curbs get a tag saying why.
    // Not on top of the car or home, whose markers sit above the scene; different reasons first, spread apart.
    const tags: typeof ruled = []
    const open = ruled.filter((r) => [start, target].every((q) => haversineMeters(q, r.face.pts[0]) > 150))
    const apart = (r: (typeof ruled)[number]) => tags.every((t) => haversineMeters(t.face.pts[0], r.face.pts[0]) > 180)
    for (const r of open) if (tags.length < 3 && apart(r) && !tags.some((t) => t.why === r.why)) tags.push(r)
    for (const r of open) if (tags.length < 3 && !tags.includes(r) && apart(r)) tags.push(r)
    const tally = new Map<string, number>()
    for (const [, w] of why) tally.set(reasonOf(w), (tally.get(reasonOf(w)) ?? 0) + 1)
    // Block sides in the walk left out only because nothing is on file for them, so an empty route can say why.
    const noRules = route.noRules ?? 0
    const reasons = [...tally]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([r]) => r.toLowerCase())
    // The first build tags the two best blocks with how long they're good for.
    const hours = new Map(route.stops.map((s) => [s.faceId, s.runwayHours]))
    // Two tags that say the same thing say nothing more than one, so the second has to read differently.
    const best = explain
      ? kept
          .filter((f) => [start, target].every((q) => haversineMeters(q, f.pts[0]) > 150))
          .map((face) => ({ face, label: goodFor(hours.get(face.id) ?? 0, byId.get(face.id)?.noSweep) }))
          .reduce<{ face: Face; label: string }[]>(
            (a, b) =>
              a.length < 2 && a.every((x) => x.label !== b.label && haversineMeters(x.face.pts[0], b.face.pts[0]) > 180)
                ? [...a, b]
                : a,
            [],
          )
      : []
    const reachM = Math.max(200, ...kept.map((f) => f.d), ...ruled.map((r) => r.face.d))
    const steps = driveSteps(route, ds, zones)
    return {
      kept,
      ruled,
      tags,
      best,
      reasons,
      noRules,
      reachM,
      // Stretches of the drive that never cross themselves, drawn in order so later passes go over earlier ones.
      layers: overpassLayers(route.polyline, 0, route.totalM),
      startsOn: steps[0]?.via[0] ?? null,
      stops: devEmpty ? 0 : steps.length,
      // The whole loop at search speed: the most it takes, since the first open space ends the drive.
      driveMin: Math.max(1, Math.round(route.totalM / SEARCH_SPEED_MS / 60)),
      // The first stops are the best ones (bucket 1): how long they're good for.
      bestUntil: route.stops[0] ? route.stops[0].nextTicket : undefined,
      bestNoSweep: !!route.stops[0] && !!byId.get(route.stops[0].faceId)?.noSweep,
    }
  }, [route, faces, ds, zones, start, target, explain])

  const live = useRef({ route, plan, onExit })
  useEffect(() => {
    live.current = { route, plan, onExit }
  })

  const signs = useMemo(() => ds.blockFaces.reduce((s, f) => s + f.signCount, 0), [ds])

  // Frame where you're starting and where you're headed now, and the whole search once the plan is in.
  useEffect(() => {
    // Already built: straight to the whole route (below).
    if (instant) return
    const pad = { top: 70, bottom: (card.current?.offsetHeight ?? 160) + 40, left: 40, right: 40 }
    const pts: LngLat[] = plan
      ? [start, target, ...plan.kept.flatMap((f) => f.pts), ...plan.ruled.flatMap((r) => r.face.pts)]
      : [start, target]
    const lngs = pts.map((p) => p[0])
    const lats = pts.map((p) => p[1])
    // At least a few blocks across, so the start doesn't fill the screen.
    const m = 0.0025
    map.fitBounds(
      [
        [Math.min(...lngs) - (plan ? 0 : m), Math.min(...lats) - (plan ? 0 : m)],
        [Math.max(...lngs) + (plan ? 0 : m), Math.max(...lats) + (plan ? 0 : m)],
      ],
      { padding: pad, bearing: 0, pitch: 0, maxZoom: 16.3, duration: reduce ? 0 : plan ? 1400 : 900 },
    )
  }, [map, plan, start, target, reduce, instant])

  // Drawn: pull back to the whole route, above the review card.
  useEffect(() => {
    if (!review || !route) return
    const pts = [start, ...route.polyline]
    const lngs = pts.map((p) => p[0])
    const lats = pts.map((p) => p[1])
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      {
        padding: { top: 60, bottom: (card.current?.offsetHeight ?? 260) + 30, left: 36, right: 36 },
        bearing: 0,
        pitch: 0,
        maxZoom: 16.5,
        duration: reduce || instant ? 0 : 900,
      },
    )
  }, [map, review, route, start, reduce, instant])

  // The scene: a canvas inside the map, under its markers, redrawn every frame from the camera as it moves.
  useEffect(() => {
    const c = document.createElement('canvas')
    c.className = 'reveal-canvas'
    map.getCanvasContainer().appendChild(c)
    const g = c.getContext('2d')!
    let raf = 0
    let reviewing = !!instant
    const t0 = performance.now()
    let held = 0
    let step = -1
    /** Tapped to skip: the first build's steps weren't read, so it explains itself again next time. */
    let skipped = false

    const frame = (now: number) => {
      const { route } = live.current
      const W = map.getContainer().clientWidth
      const H = map.getContainer().clientHeight
      const dpr = Math.min(devicePixelRatio, 2)
      if (c.width !== Math.round(W * dpr)) c.width = Math.round(W * dpr)
      if (c.height !== Math.round(H * dpr)) c.height = Math.round(H * dpr)
      // Until the plan is in, the clock waits at the end of the first step (it nearly always is in by then).
      const wait = total * STEPS[1] - 1
      const drawn = total * HANDOFF
      let t = now - t0 - held
      if (!route && t > wait) {
        held += t - wait
        t = wait
      }
      // A tap skips ahead to the drawn route.
      if (skip.current && route && t < drawn) {
        skipped = true
        held -= drawn - t
        t = drawn
      }
      skip.current = false
      // The drawn route holds for a look until Start.
      if (!started.current && t > drawn) {
        held += t - drawn
        t = drawn
      }
      // Dev only: ?revealAt=0.5 holds the timeline there, to look at one moment.
      const hold = import.meta.env.DEV ? new URLSearchParams(location.search).get('revealAt') : null
      if (hold != null && route) {
        const p = Number(hold)
        setK(p)
        g.setTransform(dpr, 0, 0, dpr, 0, 0)
        g.clearRect(0, 0, W, H)
        draw(g, W, H, p)
        raf = requestAnimationFrame(frame)
        return
      }
      const p = clamp01(t / total)
      setK(p)
      const s = STEPS.findLastIndex((x) => p >= x)
      if (s !== step) {
        if (step >= 0) navigator.vibrate?.(8)
        step = s
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, W, H)
      draw(g, W, H, p)
      if (p >= HANDOFF && !reviewing) {
        reviewing = true
        setReview(true)
        if (explain && !skipped) markFirstRouteSeen()
        navigator.vibrate?.([10, 60, 14])
      }
      if (p >= 1) {
        live.current.onExit()
        return
      }
      raf = requestAnimationFrame(frame)
    }

    const P = (q: LngLat): [number, number] => {
      const v = map.project(q)
      return [v.x, v.y]
    }
    /** A curb: its street's line, pushed toward its own side. */
    const curb = (f: Face, off: number) => {
      const s = f.pts.map(P)
      g.beginPath()
      for (let i = 0; i < s.length; i++) {
        const a = s[Math.max(0, i - 1)]
        const b = s[Math.min(s.length - 1, i + 1)]
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        // Left of travel on screen (y down) is (dy, -dx).
        const k = f.left ? 1 : -1
        const x = s[i][0] + ((b[1] - a[1]) / len) * off * k
        const y = s[i][1] - ((b[0] - a[0]) / len) * off * k
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
    }
    /** Screen boxes already taken this frame: the car and home markers, then each tag drawn. */
    type Box = [number, number, number, number]
    let taken: Box[] = []
    const hits = (b: Box) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])
    /** A tag over a point. One that would sit on a marker or another tag is left out (4 px of air around each). */
    const pill = (x: number, y: number, text: string, dot: string, a: number, rise: number) => {
      if (a <= 0) return
      g.save()
      g.font = `600 12px ${FONT}`
      const w = g.measureText(text).width + 30
      const h = 26
      const px = x - w / 2
      const top = y - h - 10
      const box: Box = [px - 4, top - 4, px + w + 4, top + h + 4]
      if (hits(box)) return g.restore()
      taken.push(box)
      g.globalAlpha = a
      const py = top - (1 - rise) * 8
      g.fillStyle = alpha(INK.bg, 0.9)
      g.strokeStyle = alpha(INK.white, 0.18)
      g.lineWidth = 1
      g.beginPath()
      g.roundRect(px, py, w, h, 13)
      g.fill()
      g.stroke()
      g.fillStyle = dot
      g.beginPath()
      g.arc(px + 13, py + h / 2, 3.5, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = INK.white
      g.textBaseline = 'middle'
      g.fillText(text, px + 22, py + h / 2 + 0.5)
      g.restore()
    }

    function draw(g: CanvasRenderingContext2D, W: number, H: number, p: number) {
      const pl = live.current.plan
      const out = 1 - ph(p, HANDOFF, 1)
      g.lineCap = 'round'
      g.lineJoin = 'round'
      // The map dims so the work reads over it, and comes back for the drive.
      g.fillStyle = alpha(INK.black, 0.5 * easeOut(ph(p, 0, 0.06)) * out)
      g.fillRect(0, 0, W, H)
      g.globalAlpha = out

      // 1. Every curb's rules, read in a ripple out from where you're headed. Each flashes as it's read and leaves a
      // faint trace.
      const quiet = 1 - 0.6 * ph(p, STEPS[4], STEPS[4] + 0.06)
      for (const f of faces) {
        const at = 0.01 + 0.14 * (f.d / AREA_M)
        if (p < at - 0.05) continue
        const flash = reduce ? 0 : bump(p, at, 0.05)
        g.strokeStyle = INK.white
        g.globalAlpha = out * Math.max(flash * 0.9, p > at ? 0.14 * quiet : 0)
        g.lineWidth = 1.5 + flash
        curb(f, 4)
        g.stroke()
      }
      g.globalAlpha = out
      if (!pl) return
      // The car and home markers (DOM, above the canvas): circles up to 44 px across, centered on their point.
      // Home right by the start is drawn 44 px off it, in its true direction (MapView).
      const sp = P(start)
      let tp = P(target)
      const gap = Math.hypot(tp[0] - sp[0], tp[1] - sp[1])
      if (gap < 44) {
        const [ux, uy] = gap > 0.5 ? [(tp[0] - sp[0]) / gap, (tp[1] - sp[1]) / gap] : [0, -1]
        tp = [sp[0] + ux * 44, sp[1] + uy * 44]
      }
      taken = [sp, tp].map(([x, y]): Box => [x - 26, y - 26, x + 26, y + 26])

      // 2. A sweep out to the edge of your walk; the curbs it passes light up.
      const tc = P(target)
      const edge = P([target[0] + pl.reachM / (111_320 * Math.cos((target[1] * Math.PI) / 180)), target[1]])
      const reachPx = Math.hypot(edge[0] - tc[0], edge[1] - tc[1]) * 1.06
      const sweep = easeInOut(ph(p, STEPS[1], STEPS[2] - 0.02))
      const r = sweep * reachPx
      if (p > STEPS[1] && p < STEPS[2] + 0.05) {
        const fade = 1 - ph(p, STEPS[2] - 0.03, STEPS[2] + 0.05)
        const grad = g.createRadialGradient(tc[0], tc[1], r * 0.6, tc[0], tc[1], Math.max(1, r))
        grad.addColorStop(0, alpha(REACH, 0))
        grad.addColorStop(1, alpha(REACH, 0.16 * fade))
        g.fillStyle = grad
        g.beginPath()
        g.arc(tc[0], tc[1], Math.max(1, r), 0, Math.PI * 2)
        g.fill()
        g.strokeStyle = REACH
        g.globalAlpha = out * 0.8 * fade
        g.lineWidth = 2
        g.stroke()
        g.globalAlpha = out
      }
      const litAt = (f: Face) => STEPS[1] + (STEPS[2] - 0.02 - STEPS[1]) * Math.min(1, f.d / (pl.reachM * 1.06))

      // 3. The curbs that won't work flash red and drop back; a few say why.
      const n = Math.max(1, pl.ruled.length)
      pl.ruled.forEach((rr, i) => {
        const lit = litAt(rr.face)
        if (p < lit) return
        const at = STEPS[2] + 0.13 * (i / n)
        const red = p >= at ? bump(p, at + 0.02, 0.04) : 0
        const gone = ph(p, at, at + 0.05)
        g.strokeStyle = red > 0.05 ? RED : INK.white
        g.globalAlpha = out * (red > 0.05 ? red : 0.85 - 0.75 * gone) * quiet
        g.lineWidth = 2.5 + red * 1.5 - gone
        if (red > 0.05) g.setLineDash([6, 4])
        curb(rr.face, 4)
        g.stroke()
        g.setLineDash([])
      })
      g.globalAlpha = out
      // 4. The rest turn green, best first.
      const m = Math.max(1, pl.kept.length)
      pl.kept.forEach((f, i) => {
        const lit = litAt(f)
        if (p < lit) return
        const at = STEPS[3] + 0.14 * (i / m)
        const on = ph(p, at, at + 0.025)
        const pop = bump(p, at + 0.02, 0.03)
        g.strokeStyle = on > 0 ? RANK : INK.white
        g.globalAlpha = out * (on > 0 ? 1 : 0.85) * (on > 0 ? 1 - 0.55 * ph(p, STEPS[4] + 0.02, HANDOFF) : 1)
        g.lineWidth = 2.5 + on * (i === 0 ? 2.5 : 1) + pop * 2.5
        curb(f, 4)
        g.stroke()
      })
      g.globalAlpha = out
      // The tags float above everything else.
      pl.tags.forEach((rr, i) => {
        const at = STEPS[2] + 0.13 * (pl.ruled.indexOf(rr) / n) + 0.01 * i
        const a = ph(p, at, at + 0.03) * (1 - ph(p, STEPS[3] + 0.02, STEPS[3] + 0.06))
        const mid = P(rr.face.pts[Math.floor(rr.face.pts.length / 2)] ?? rr.face.pts[0])
        pill(mid[0], mid[1], rr.why, RED, a * out, easeOut(ph(p, at, at + 0.04)))
      })
      // First build: the best blocks say how long they're good for while they're ranked.
      pl.best.forEach((b, i) => {
        const at = STEPS[3] + 0.14 * (pl.kept.indexOf(b.face) / m) + 0.02 * i
        // Gone before the route line gets going, since it runs through these very blocks.
        const a = ph(p, at, at + 0.03) * (1 - ph(p, STEPS[4] - 0.01, STEPS[4] + 0.02))
        const mid = P(b.face.pts[Math.floor(b.face.pts.length / 2)] ?? b.face.pts[0])
        pill(mid[0], mid[1], b.label, RANK_TAG, a * out, easeOut(ph(p, at, at + 0.04)))
      })

      // 5. The route, drawn out of the car: a dotted run to where it starts, then the drive, in stretches that never
      // cross themselves. Each gets its own black edge and a slightly lighter yellow than the one before, so where the
      // drive comes back over itself the later pass clearly goes over the earlier one, as on the drive's full-route
      // view; chevrons give the direction.
      const route = live.current.route
      if (!route || route.polyline.length < 2) return
      const draw = easeInOut(ph(p, STEPS[4], HANDOFF - 0.01))
      if (draw <= 0) return
      const approachM = haversineMeters(start, route.polyline[0])
      const D = draw * (approachM + route.totalM)
      let head = P(start)
      if (approachM > 2) {
        const a = P(start)
        const b = P(route.polyline[0])
        const f = clamp01(D / approachM)
        head = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
        g.save()
        g.setLineDash([0.1, 8])
        g.strokeStyle = YELLOW
        g.lineWidth = 4
        g.beginPath()
        g.moveTo(a[0], a[1])
        g.lineTo(head[0], head[1])
        g.stroke()
        g.restore()
      }
      const driven = D - approachM
      if (driven > 0) {
        // A little right of travel, like the drive's own line, so a street driven both ways shows two lines.
        const right = (pts: [number, number][]) =>
          pts.map((q, i): [number, number] => {
            const a = pts[Math.max(0, i - 1)]
            const b = pts[Math.min(pts.length - 1, i + 1)]
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
            return [q[0] - ((b[1] - a[1]) / len) * 3.5, q[1] + ((b[0] - a[0]) / len) * 3.5]
          })
        const n = pl.layers.length
        const drawn = pl.layers
          .map(([a, b], level) => ({ level, a, b }))
          .filter(({ a }) => a < driven)
          .map(({ level, a, b }) => ({ level, pts: right(sliceLine(route.polyline, a, Math.min(b, driven)).map(P)) }))
          .filter((l) => l.pts.length > 1)
        const stroke = (pts: [number, number][]) => {
          g.beginPath()
          pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])))
          g.stroke()
        }
        g.strokeStyle = alpha(YELLOW, 0.2)
        g.lineWidth = 16
        for (const l of drawn) stroke(l.pts)
        for (const l of drawn) {
          const t = n > 1 ? l.level / (n - 1) : 0
          g.strokeStyle = INK.black
          g.lineWidth = 11
          stroke(l.pts)
          g.strokeStyle = `hsl(48 97% ${51 + 22 * t}%)` // ds-allow: score line steps, canvas only
          g.lineWidth = 6.5
          stroke(l.pts)
          chevrons(l.pts)
        }
        const last = drawn[drawn.length - 1]?.pts
        if (last) head = last[last.length - 1]
      }
      // The head of the line, with a soft glow, gone once the line is done (its end is nothing in particular).
      if (draw >= 1) return
      const glow = g.createRadialGradient(head[0], head[1], 0, head[0], head[1], 22)
      glow.addColorStop(0, alpha(YELLOW, 0.55))
      glow.addColorStop(1, alpha(YELLOW, 0))
      g.fillStyle = glow
      g.beginPath()
      g.arc(head[0], head[1], 22, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = INK.white
      g.beginPath()
      g.arc(head[0], head[1], 4, 0, Math.PI * 2)
      g.fill()
    }

    /** Small black chevrons along a stretch, pointing the way it's driven. */
    function chevrons(pts: [number, number][]) {
      const gap = 64
      let next = gap / 2
      let walked = 0
      g.strokeStyle = INK.black
      g.lineWidth = 2
      g.lineCap = 'round'
      g.lineJoin = 'round'
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1]
        const [x1, y1] = pts[i]
        const len = Math.hypot(x1 - x0, y1 - y0)
        while (len > 0 && next <= walked + len) {
          const f = (next - walked) / len
          g.save()
          g.translate(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f)
          g.rotate(Math.atan2(y1 - y0, x1 - x0))
          g.beginPath()
          g.moveTo(-1.5, -2.6)
          g.lineTo(1.5, 0)
          g.lineTo(-1.5, 2.6)
          g.stroke()
          g.restore()
          next += gap
        }
        walked += len
      }
    }

    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      c.remove()
    }
  }, [map, faces, start, target, total, reduce, explain, instant])

  const facts = plan
  const n = (v: number, s: number) => {
    const a = STEPS[s]
    const b = STEPS[s + 1] ?? HANDOFF
    return Math.round(v * easeOut(ph(k, a, b))).toLocaleString()
  }
  const out = facts ? n(facts.ruled.length, 2) : ''
  const reasons = facts?.reasons.length ? `: ${facts.reasons.join(', ')}` : ''
  const rows: [string, string][] = explain
    ? [
        ['Reading every parking sign', `${n(signs, 0)} signs: sweeping, meters, no parking`],
        ['Finding blocks nearby', facts ? `${n(facts.kept.length + facts.ruled.length, 1)} blocks nearby` : ''],
        ['Crossing off blocks in red', facts ? `${out} ${out === '1' ? 'block is' : 'blocks are'} out${reasons}` : ''],
        [
          'Ranking the rest in green',
          facts ? `${n(facts.kept.length, 3)} left. The longer you can stay, the higher it ranks.` : '',
        ],
        [
          'Best blocks first',
          `It may zigzag to keep that order.${facts?.startsOn ? ` Starts on ${facts.startsOn}.` : ''}`,
        ],
      ]
    : [
        ['Reading parking signs', `${n(signs, 0)} signs`],
        [
          'Checking blocks in your walk',
          facts ? `${n(facts.kept.length + facts.ruled.length, 1)} blocks within reach` : '',
        ],
        [
          'Ruling out what won’t work',
          facts
            ? `${n(facts.ruled.length, 2)} blocks${facts.reasons.length ? ` · ${facts.reasons.join(', ')}` : ''}`
            : '',
        ],
        ['Ranking what’s left', facts ? `${n(facts.kept.length, 3)} worth a look` : ''],
        ['Setting the driving order', facts?.startsOn ? `Starting on ${facts.startsOn}` : ''],
      ]
  const active = Math.max(
    0,
    STEPS.findLastIndex((s) => k >= s),
  )
  const Icon = STEP_ICON[active]
  const leaving = review && k > HANDOFF

  if (review && facts)
    return createPortal(
      <div className={`reveal review${leaving ? ' leaving' : ''}${instant ? ' instant' : ''}`}>
        <div className="reveal-card" ref={card} role="dialog" aria-label="Your route">
          <ScreenHeader title="Your route" onClose={() => onChoose({ kind: 'cancel' })} closeLabel="Cancel" />
          {facts.stops ? (
            <>
              {facts.startsOn && (
                <p className="reveal-payoff">
                  Starts on <b>{facts.startsOn}</b>
                </p>
              )}
              <p className="reveal-summary">
                Up to {facts.driveMin} min of driving.
                {facts.bestUntil !== undefined &&
                  (facts.bestUntil
                    ? ` The best blocks are good until ${fmtWhen(facts.bestUntil)}.`
                    : facts.bestNoSweep
                      ? ' The best blocks have no sweeping.'
                      : ' The best blocks are good for 45+ days.')}
              </p>
            </>
          ) : (
            <p className="reveal-summary">
              No legal spots within your walk.
              {facts.noRules > 0 &&
                ` ${facts.noRules.toLocaleString()} ${facts.noRules === 1 ? 'block side has' : 'block sides have'} no rules on file, so Dodger leaves ${facts.noRules === 1 ? 'it' : 'them'} out.`}{' '}
              Try one of the changes below.
            </p>
          )}
          <div className="chips reveal-changes" role="group" aria-label="Change the route">
            {changes.map((c) => (
              <Button
                key={c.id}
                variant="secondary"
                className="day reveal-change"
                onClick={() => onChoose({ kind: 'change', id: c.id })}
              >
                <c.icon strokeWidth={2.4} aria-hidden />
                {c.label}
              </Button>
            ))}
          </div>
          <Button
            variant="primary"
            size="lg"
            disabled={checking}
            onClick={() => {
              // The tap that lets iPhone speak the drive later.
              unlockVoice()
              void checkThenStart()
            }}
          >
            {checking ? 'Finding you…' : 'Start driving'}
          </Button>
          {waiting && car && (
            <WaitForCar car={car} onArrive={(from) => beginDrive(from)} onCancel={() => setWaiting(false)} />
          )}
        </div>
      </div>,
      document.body,
    )

  // Already built: no build card, not even for the frame before the drawn route.
  if (instant) return null

  return createPortal(
    <div className="reveal" onClick={() => (skip.current = true)}>
      <div className={`reveal-card${explain ? ' explain' : ''}`} ref={card} role="status" aria-live="polite">
        <div className="reveal-head">
          <b>{revising ? 'Reworking your route' : 'Building your route'}</b>
          <span>Tap to skip</span>
        </div>
        <div className="reveal-bar" aria-hidden>
          {STEPS.map((s, i) => (
            <i key={s} style={{ '--k': ph(k, s, STEPS[i + 1] ?? HANDOFF) } as CSSProperties} />
          ))}
        </div>
        <div className="reveal-step" key={active}>
          <span className={`reveal-icon${explain && active === 2 ? ' out' : ''}`}>
            <Icon size={20} strokeWidth={2.2} />
          </span>
          <span className="reveal-text">
            <b>{rows[active][0]}</b>
            <span>{rows[active][1] || ' '}</span>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
