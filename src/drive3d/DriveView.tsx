import { notesOn } from '../ui/noteTool.ts'
import {
  ArrowUp,
  Ban,
  Check,
  CircleHelp,
  Clock,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  House,
  MapPin,
  Pause,
  Play,
  Undo2,
  Video,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { Calendar } from '../engine/calendar.ts'
import { PARK_SLOPE_CENTER, type LngLat } from '../engine/geo.ts'
import { locateOnLine, type Turn } from '../engine/line.ts'
import type { Route } from '../engine/router.ts'
import { aimSide, driveSteps, legAt, type DriveStep } from '../engine/steps.ts'
import type { Dataset, Scene } from '../engine/types.ts'
import { usePrefs } from '../store/prefs.ts'
import { ensureArea, loadScene } from '../ui/dataset.ts'
import { plan } from '../ui/planner.ts'
import { geoPermission, locate } from '../ui/location.ts'
import type { CurbState } from './curbs.ts'
import { DEMO_HOME, demoRoute } from './demo.ts'
import { Atmosphere, currentConditions, skyTime, type Conditions, type Weather } from './atmosphere.ts'
import { Destination } from './destination.ts'
import { currentDecor } from './holidays.ts'
import { TunePanel } from './TunePanel.tsx'
import './drive3d.css'
import { REBUILD_KEYS, onTune, tune } from './tuning.ts'
import type { XY } from './geom.ts'
import { season, seasonDate } from './trees.ts'
import { toXY } from './geom.ts'
import { chaseCam, chaseLens, type ChaseCam } from './chaseCam.ts'
import { Drive, type CurbNow, type Here } from './drive.ts'
import { World, STATE_COLOR } from './world.ts'
import { useNow } from '../ui/useNow.ts'

/** Simulated cruising speed (from the tuning, in mph) and how much it drops into a sharp turn. */
const NY_HOUR = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const cruiseMs = () => tune.demoSpeedMph * 0.44704
const TURN_SLOW = 0.75

type Maneuver = { m: number; turn: Turn | null; street: string }
type Hud = {
  m: number
  next: Maneuver | null
  step: DriveStep | null
  /** The street of the block to check, as the drive card names it. */
  block: string | null
  checking: boolean
  here: Here
  remainingM: number
  speed: number
  fps: number
  chunksPending: number
  /** Home (or the destination) once it's close: how far, and on which side. */
  dest: { label: string; dist: number; side: 'left' | 'right'; ahead: number } | null
}

/** Where to highlight: a point (home or ?near=), or a sample house on a demo drive's block. */
type DestSpec =
  { kind: 'point'; at: LngLat; label: 'Home' | 'Destination' } | { kind: 'address'; address: string } | null

const FT = 3.28084
function fmtDist(m: number): string {
  if (m < 0) return 'now'
  const ft = m * FT
  if (ft < 1000) return `${Math.max(10, Math.round(ft / 10) * 10)} ft`
  return `${(m / 1609.34).toFixed(1)} mi`
}

function TurnIcon({ turn, size = 34 }: { turn: Turn | null; size?: number }) {
  if (turn === 'left') return <CornerUpLeft size={size} strokeWidth={2.6} />
  if (turn === 'right') return <CornerUpRight size={size} strokeWidth={2.6} />
  if (turn === 'uturn') return <Undo2 size={size} strokeWidth={2.6} />
  return <ArrowUp size={size} strokeWidth={2.6} />
}

const verb = (t: Turn | null) =>
  t === 'left' ? 'Turn left onto' : t === 'right' ? 'Turn right onto' : t === 'uturn' ? 'U-turn on' : 'Continue on'

const STATE_ICON: Record<CurbState, typeof Check> = { good: Check, soon: Clock, no: Ban, unknown: CircleHelp }

/** What's on one curb beside you right now, as a line bullet, and what comes next on it. */
function CurbSide({ side, c }: { side: 'left' | 'right'; c: CurbNow }) {
  const p = c.piece
  if (!p)
    return (
      <div className={`d3-side ${side} empty`}>
        <span className="txt">
          <b>No parking</b>
        </span>
      </div>
    )
  const Icon = STATE_ICON[p.state]
  return (
    <div className={`d3-side ${side}`}>
      <span className={`d3-bullet ${p.state}`} style={{ background: STATE_COLOR[p.state] }}>
        <Icon size={13} strokeWidth={3} />
      </span>
      {/* One idea per curb, readable at a glance: legal and until when, or what's in the way and what's next. */}
      <span className="txt">
        <b>{p.label}</b>
        {p.state === 'good' || p.state === 'soon' ? (
          <span>{p.detail}</span>
        ) : c.next && (c.next.piece.state === 'good' || c.next.piece.state === 'soon') ? (
          <span>Legal in {fmtDist(c.next.inM)}</span>
        ) : null}
      </span>
    </div>
  )
}

/** Inside the app: the drive's own route, where you are, and the way back to the map. */
type Props = {
  route?: Route
  /** Where the car is now: GPS, or where the drive was planned from. */
  from?: LngLat | null
  /** Follow GPS from the start, when there's a fix. */
  gps?: boolean
  near?: LngLat | null
  /** Height of the app's drive drawer: the street fills the screen above it. */
  bottomInset?: number
  /**
   * Switching views: the app's map does the zooming, and the street crossfades with it at street level. `held` keeps
   * the street hidden while the map zooms in; `leaving` fades it out over the map.
   */
  held?: boolean
  leaving?: boolean
  /** Where the car is along the route (meters), a few times a second, so the map can meet it there. */
  onAlong?: (m: number) => void
  /** The drive card's current step: the street view shows the same block, and never drives on past it by itself. */
  at?: number
  /** Where the street camera is, every frame, so the map can take over from exactly there. */
  cam?: { current: ChaseCam | null }
}

async function load(given: Props) {
  const prefs = usePrefs.getState()
  const q = new URLSearchParams(location.search)
  const from = q.get('from')?.split(',').map(Number)
  const start: LngLat =
    from?.length === 2 && from.every(isFinite) ? [from[0], from[1]] : (prefs.home ?? PARK_SLOPE_CENTER)
  const ds0 = await ensureArea([start])
  const near = given.near ?? q.get('near')?.split(',').map(Number)
  const demo = q.get('demo')
  // ?home=206 Berkeley Place marks that building; ?near=lng,lat marks a destination; else the demo's or your home.
  const homeAddress = q.get('home') ?? (demo ? DEMO_HOME[demo] : undefined)
  const dest: DestSpec = homeAddress
    ? { kind: 'address', address: homeAddress }
    : near?.length === 2 && near.every(isFinite)
      ? { kind: 'point', at: [near[0], near[1]], label: 'Destination' }
      : prefs.home
        ? { kind: 'point', at: prefs.home, label: 'Home' }
        : null
  // The streets and the 3D scene around the route, from tiles: both ends and home.
  const around = async (route: Route) => {
    const ds = await ensureArea([route.polyline[0] ?? start, route.polyline.at(-1) ?? start, ...(prefs.home ? [prefs.home] : [])])
    return { ds, scene: await loadScene(), route, prefs, dest }
  }
  if (given.route) return around(given.route)
  if (demo) {
    const cal = new Calendar({ schoolHolidays: true, edits: prefs.calendarEdits })
    const route = demoRoute(demo, ds0, cal, new Date())
    if (!route) throw new Error(`no demo drive named "${demo}"`)
    return around(route)
  }
  return around(await plan({ ...prefs, home: prefs.home ?? start }, { start, startAt: new Date(), mode: 'max' }))
}

/** Driving mode: the car from behind in a 3D Brooklyn, with the next move and the curbs beside you. */
export function DriveView(props: Props = {}) {
  const inApp = !!props.route
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState('Planning a route…')
  const [hud, setHud] = useState<Hud | null>(null)
  const now = useNow()
  const [playing, setPlaying] = useState(true)
  const [rate, setRate] = useState(1)
  const [view, setView] = useState(0)
  // In the app you're really driving: follow GPS when there's a fix.
  const [gps, setGps] = useState(inApp && !!props.gps)
  const ctl = useRef({
    playing: true,
    rate: 1,
    view: 0,
    gps: inApp && !!props.gps,
    seek: null as number | null,
    startWatch: null as (() => void) | null,
    /** Bottom inset, read by resize: the framing that cuts off the road below the car is for the app's view. */
    inset: props.bottomInset ?? 0,
  })
  const [ready, setReady] = useState(false)
  useEffect(() => {
    ctl.current.inset = props.bottomInset ?? 0
  }, [props.bottomInset])
  const onAlong = useRef(props.onAlong)
  const atRef = useRef(props.at)
  const camOut = useRef(props.cam)
  const held = useRef(props.held)
  const leftAt = useRef(0)
  useEffect(() => {
    held.current = props.held
    leftAt.current = props.leaving ? leftAt.current || performance.now() : 0
    onAlong.current = props.onAlong
    camOut.current = props.cam
    atRef.current = props.at
  })
  // A GPS fix that arrives after the street opened: follow it from then on.
  const [gpsSeen, setGpsSeen] = useState(!!props.gps)
  if (inApp && props.gps && !gpsSeen) {
    setGpsSeen(true)
    setGps(true)
  }
  useEffect(() => {
    Object.assign(ctl.current, { playing, rate, view, gps })
    // Starts the watch once location is allowed; does nothing if it's already running.
    if (gps) ctl.current.startWatch?.()
  }, [playing, rate, view, gps])
  const debug = new URLSearchParams(location.search).has('debug')
  const scrubbable = new URLSearchParams(location.search).has('demo')

  useEffect(() => {
    let alive = true
    let raf = 0
    let watch: number | null = null
    let skyTimer: ReturnType<typeof setInterval> | undefined
    let offTune = () => {}
    let renderer: THREE.WebGLRenderer | null = null
    const cleanups: (() => void)[] = []
    const t0 = performance.now()
    ;(async () => {
      let data: { ds: Dataset; scene: Scene; route: Route; prefs: ReturnType<typeof usePrefs.getState>; dest: DestSpec }
      try {
        data = await load(props)
      } catch (e) {
        setStatus(`Couldn't plan a route: ${(e as Error).message}`)
        return
      }
      if (!alive) return
      const { ds, scene: sceneData, route, prefs, dest } = data
      if (route.polyline.length < 2 || !route.path?.length) return setStatus('No route found from here.')
      setStatus('Building the street…')
      // The street's labels are drawn on canvases in Gabarito; have it ready so the first ones don't fall back.
      await document.fonts?.load('700 40px Gabarito').catch(() => undefined)
      if (!alive) return
      const cal = new Calendar({ schoolHolidays: true, edits: prefs.calendarEdits })
      const steps = driveSteps(route, ds, prefs.zones)
      const q = new URLSearchParams(location.search)
      // ?holiday=winter|hanukkah|halloween|july4|easter|off forces the decorations; otherwise they follow the calendar.
      const world = new World(ds, sceneData, cal, new Date(), { decor: currentDecor(q.get('holiday')) })
      const drive = new Drive(world, route, steps)
      const destLot =
        dest?.kind === 'address'
          ? world.lotByAddress(dest.address)
          : dest?.kind === 'point'
            ? world.nearestLot(toXY(dest.at))
            : null
      if (dest?.kind === 'address' && destLot === null) console.warn(`drive3d: no building at "${dest.address}"`)
      const destination =
        destLot !== null && world.lotFrame(destLot)
          ? new Destination(world, destLot, dest?.kind === 'point' ? dest.label : 'Home')
          : null
      const maneuvers: Maneuver[] = steps
        .flatMap((s) => s.via.map((street, i) => ({ m: s.viaM[i], turn: s.turns[i], street })))
        .filter((x) => x.turn !== null)

      const canvas = canvasRef.current!
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
        // Kept for the Note tool's screen picture, on Matt's phone only.
        preserveDrawingBuffer: notesOn(),
      })
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.25
      const scene = new THREE.Scene()
      const atmos = new Atmosphere(scene, renderer, (k) => {
        world.setNight(k)
        world.setDaylight(1 - k)
        drive.setNight(k)
        destination?.setNight(k)
      })
      // The sky follows the clock (or ?sky=) and the weather (or ?weather=), checked again every few minutes.
      const params = new URLSearchParams(location.search)
      // The tuning panel wins (it's the live control), then the URL's demo parameters, then the clock and live weather.
      const forcedWeather = () => (tune.weather !== 'auto' ? tune.weather : params.get('weather')) as Weather | null
      const forcedSky = () =>
        tune.sky === 'auto'
          ? params.get('sky')
          : tune.sky === 'custom'
            ? `${Math.floor(tune.skyHour)}:${String(Math.round((tune.skyHour % 1) * 60)).padStart(2, '0')}`
            : tune.sky
      let live: Conditions = { weather: 'clear', tempF: null, mean14F: null }
      let conditions: Conditions = live
      // Trees follow the date (or ?season=) and how warm the last two weeks were; computed here, no waiting on the network.
      const leafDate = seasonDate(params.get('season'))
      world.showTrees = params.has('trees') || tune.streetTrees
      const refreshSky = () => {
        conditions = { ...live, weather: forcedWeather() ?? live.weather }
        const at = skyTime(forcedSky())
        atmos.set(at, conditions.weather)
        // Shop hours follow the same clock as the sky.
        const [hh, mm] = NY_HOUR.format(at).split(':').map(Number)
        world.setHour((hh % 24) + mm / 60)
        world.setSeason(season(leafDate ?? new Date(), leafDate ? null : conditions.mean14F))
      }
      refreshSky()
      void currentConditions().then((c) => {
        live = c
        if (alive) refreshSky()
      })
      skyTimer = setInterval(() => {
        void currentConditions().then((c) => {
          live = c
          refreshSky()
        })
      }, 3 * 60_000)
      scene.add(world.root, drive.group)
      if (destination) scene.add(destination.group)
      const camera = new THREE.PerspectiveCamera(58, 1, 0.5, 600)
      let lens = chaseLens(1, 1, 0)
      const resize = () => {
        const w = canvas.clientWidth
        const h = canvas.clientHeight
        // Hidden or taken out of the page: keep the last size. A 0×0 lens is all NaN, and the map follows this camera.
        if (!w || !h) return
        renderer!.setSize(w, h, false)
        // In the app, above a short drawer, the chase camera would leave empty, unlit road below the car. The lens
        // renders the top of a taller view at the same scale instead: the car sits low and the street ahead gets the room.
        lens = chaseLens(w, h, inApp ? ctl.current.inset : 0)
        camera.aspect = w / lens.fullH
        camera.fov = lens.fov
        if (lens.fullH > h) camera.setViewOffset(w, lens.fullH, 0, 0, w, h)
        else camera.clearViewOffset()
        camera.updateProjectionMatrix()
      }
      resize()
      // The drawer above the app's 3D view can be dragged, so follow the canvas itself, not just the window.
      const sized = new ResizeObserver(resize)
      sized.observe(canvas)
      cleanups.push(() => sized.disconnect())

      // Pick up where you are on the route, so swapping in from the map doesn't restart the drive. Look only around
      // the card's leg: the drive often passes the same street twice (the car's own block, say).
      const leg = atRef.current != null ? steps[atRef.current] : undefined
      const at = props.from
        ? locateOnLine(
            route.polyline,
            props.from,
            leg ? Math.max(0, leg.fromM - 50) : 0,
            leg ? leg.toM + 30 : route.totalM,
          )
        : null
      let m = at && at.offM < 60 ? at.alongM : (leg?.fromM ?? 0)
      const blockName = new Map(ds.blockFaces.map((f) => [f.id, f.name]))
      let speed = 0
      world.prime(drive.pose(m).p)
      if (debug) console.log(`drive3d ready in ${Math.round(performance.now() - t0)} ms`)
      setStatus('')

      // Only follow GPS once location is allowed: the drive never opens the system prompt itself. The Follow GPS
      // button asks first and then starts the watch.
      const startWatch = () => {
        if (watch !== null || geoPermission() !== 'granted') return
        watch = navigator.geolocation.watchPosition(
          (pos) => {
            if (!ctl.current.gps) return
            const hit = locateOnLine(
              route.polyline,
              [pos.coords.longitude, pos.coords.latitude],
              Math.max(0, m - 60),
              m + 400,
            )
            if (hit && hit.offM < 40) ctl.current.seek = hit.alongM
          },
          () => {},
          { enableHighAccuracy: true },
        )
      }
      ctl.current.startWatch = startWatch
      startWatch()

      const looping = new URLSearchParams(location.search).has('demo')
      let endedAt = 0
      let last = performance.now()
      let lastHud = 0
      let frames = 0
      let fpsAt = last
      let fps = 0
      let focusW = 0
      let drawn = 0
      const look = new THREE.Vector3()
      const tick = (now: number) => {
        // React takes a replaced street (a reroute, a longer route) out of the page before its cleanup stops this
        // loop. Stop here instead of drawing, and writing the shared chase camera, from a canvas that's gone.
        if (!canvas.isConnected) return
        raf = requestAnimationFrame(tick)
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now
        const c = ctl.current
        if (c.gps) {
          // Glide to the GPS fix instead of jumping, so a 1 Hz fix still looks like driving.
          if (c.seek !== null) {
            const gap = c.seek - m
            speed = Math.max(0, gap) * 1.2
            m += gap * (1 - Math.exp(-dt * 1.5))
          }
        } else {
          if (c.seek !== null) {
            m = c.seek
            c.seek = null
          }
          const target = c.playing ? cruiseMs() * c.rate * (1 - TURN_SLOW * Math.min(1, drive.bendAhead(m) * 2.2)) : 0
          speed += (target - speed) * (1 - Math.exp(-dt * 2.5))
          // In the app without GPS, the car drives to the end of the card's leg and waits there, so the street and the
          // card stay on the same block.
          const leg = inApp && atRef.current != null ? steps[atRef.current] : undefined
          m = Math.min(leg?.toM ?? route.totalM, m + speed * dt)
          // A demo drive plays on a loop: hold at the end for a moment, then start over.
          if (looping && m >= route.totalM) {
            endedAt ||= now
            if (now - endedAt > 2000) {
              m = 0
              speed = 0
              endedAt = 0
            }
          }
        }
        // Arriving home: on its street, the camera turns toward it from ~45 m out and lets go once you're past.
        let focus: { at: XY; weight: number } | undefined
        if (destination) {
          const pose = drive.pose(m)
          const { ahead, onStreet } = destination.from(pose.p, pose.t)
          const w = !onStreet
            ? 0
            : ahead > 15
              ? 1 - Math.min(1, (ahead - 15) / 30)
              : ahead > -5
                ? 1
                : 1 - Math.min(1, (-5 - ahead) / 20)
          focusW += (w * w * (3 - 2 * w) * tune.homeSwing - focusW) * (1 - Math.exp(-dt * 3))
          focus = { at: destination.front, weight: focusW }
        }
        const p = drive.frame(m, dt, camera, c.view, focus)
        if (camOut.current) {
          camera.getWorldDirection(look)
          const e = camera.position
          camOut.current.current = chaseCam([e.x, -e.z], e.y, [e.x + look.x, -(e.z + look.z)], e.y + look.y, lens, drawn >= 2)
        }
        atmos.frame(dt, now / 1000, drive.car.position, camera)
        if (destination) {
          const pose = drive.pose(m)
          destination.frame(now / 1000, camera, destination.from(pose.p, pose.t).ahead)
        }
        const pending = world.update(p, 1)
        // Held back while the map flies in: once the first frames are drawn (the slow ones), the street skips drawing
        // until it's shown, and leaves the map the whole frame.
        // Fading out, likewise once it's gone: it stays until the map has pulled away (unmounting stalls a frame).
        if ((held.current && drawn >= 2) || (leftAt.current && now - leftAt.current > 300)) return
        renderer!.render(scene, camera)
        frames++
        // The first frame compiles the shaders and can take most of a second, so fade in only once frames are flowing.
        if (++drawn === 2) {
          // Straight on the element as well: a heavy frame can hold back React's render by a second or more.
          rootRef.current?.classList.add('ready')
          setReady(true)
        }
        if (now - fpsAt > 1000) {
          fps = Math.round((frames * 1000) / (now - fpsAt))
          frames = 0
          fpsAt = now
        }
        if (now - lastHud > 150) {
          lastHud = now
          onAlong.current?.(m)
          const { step, checking } = legAt(steps, m, inApp ? atRef.current : null)
          setHud({
            m,
            next: maneuvers.find((x) => x.m > m + 3) ?? null,
            step,
            block: step ? (blockName.get(step.stops[0].faceId) ?? step.via.at(-1) ?? null) : null,
            checking,
            here: drive.here(m),
            remainingM: route.totalM - m,
            speed,
            fps,
            chunksPending: pending,
            dest: (() => {
              if (!destination) return null
              const pose = drive.pose(m)
              const d = destination.from(pose.p, pose.t)
              // Gone once it's beside you: the chase camera can't see that far to the side.
              return d.onStreet && d.dist < 160 && d.ahead > 2 ? { label: destination.label, ...d } : null
            })(),
          })
        }
      }
      // The tuning panel: rebuild the street for what changes its contents, restyle in place for the rest.
      offTune = onTune((keys) => {
        world.showTrees = params.has('trees') || tune.streetTrees
        if (keys.some((k) => REBUILD_KEYS.includes(k))) {
          world.setDecor(currentDecor(q.get('holiday')))
          world.prime(drive.pose(m).p)
        }
        world.applyTune()
        refreshSky()
        resize()
      })
      world.applyTune()
      raf = requestAnimationFrame(tick)
      ;(window as unknown as { __drive3d: unknown }).__drive3d = {
        world,
        drive,
        route,
        steps,
        renderer,
        atmos,
        scene,
        camera,
        ctl: ctl.current,
      }
    })()
    return () => {
      cleanups.forEach((f) => f())
      alive = false
      cancelAnimationFrame(raf)
      if (watch !== null) navigator.geolocation.clearWatch(watch)
      clearInterval(skyTimer)
      offTune()
      renderer?.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const step = hud?.step
  const tuning = new URLSearchParams(location.search).has('tune')
  const bestSide = step?.sides[0]?.side
  // When both sides are legal but one stays legal a day longer, say which to aim for (the drive card shows why).
  const aim = step?.curbs ? aimSide(step.curbs, now) : null
  const lookLine = aim
    ? `Aim for the ${aim} side`
    : step && step.sides.length > 1
      ? 'Check both sides'
      : `Check the ${bestSide} side`
  return (
    <div
      ref={rootRef}
      className={
        inApp ? `d3 in-app${ready ? ' ready' : ''}${props.held ? ' held' : ''}${props.leaving ? ' leaving' : ''}` : 'd3'
      }
      style={inApp ? { bottom: Math.max(0, (props.bottomInset ?? 0) - 24) } : undefined}
    >
      <canvas ref={canvasRef} className="d3-canvas" />
      {tuning && (
        <TunePanel
          stats={() => (window as unknown as { __drive3d?: { world: World } }).__drive3d?.world.decorStats() ?? null}
        />
      )}
      {status && <div className="d3-status">{status}</div>}
      {hud && (
        // One card: the instruction, then (on the block to check) both curbs beside you, then home when it's here.
        <div className="d3-top">
          <div className={`d3-card ${hud.checking ? 'check' : ''}`}>
            <div className="d3-main">
              {hud.checking && step ? (
                <>
                  <div className="d3-turn look" aria-hidden>
                    {aim ? (aim === 'left' ? '◀' : '▶') : step.sides.length > 1 ? '◀ ▶' : bestSide === 'left' ? '◀' : '▶'}
                  </div>
                  <div className="body">
                    <div className="big">{lookLine}</div>
                    <div className="sub">{hud.here.street}</div>
                  </div>
                </>
              ) : (
                <>
                  <div className="d3-turn">
                    <TurnIcon turn={hud.next?.turn ?? 'straight'} size={26} />
                  </div>
                  <div className="body">
                    {hud.next ? (
                      <>
                        <div className="big">{fmtDist(hud.next.m - hud.m)}</div>
                        <div className="sub">
                          {verb(hud.next.turn)} <b>{hud.next.street}</b>
                        </div>
                      </>
                    ) : hud.remainingM > 3 ? (
                      <>
                        <div className="big">{fmtDist(hud.remainingM)}</div>
                        <div className="sub">
                          Next block on <b>{hud.here.street}</b>
                        </div>
                      </>
                    ) : (
                      <div className="big">You’re here</div>
                    )}
                  </div>
                </>
              )}
            </div>
            {/* In the app the drawer names the block to check, so the card keeps to the one instruction: the street stays in view. */}
            {step && !hud.checking && !inApp && (
              <div className="d3-then">
                <span className="what">
                  Then {lookLine.charAt(0).toLowerCase() + lookLine.slice(1)} on{' '}
                  <b>{hud.block ?? hud.here.street}</b>
                </span>
                <span className="dist">{fmtDist(step.blockM - hud.m)}</span>
              </div>
            )}
            {/* In the app, the drive card's big left and right cards say each side's stay; this smaller live strip is
                for the stand-alone 3D drive only, so the screen never shows two versions of the same sides. */}
            {!inApp && (
              <div className="d3-curbs">
                <CurbSide side="left" c={hud.here.left} />
                <i className="rule" />
                <CurbSide side="right" c={hud.here.right} />
              </div>
            )}
            {hud.dest && (!inApp || (hud.dest.ahead < 30 && !hud.checking)) && (
              <div className="d3-dest">
                <span className="pin">
                  {hud.dest.label === 'Home' ? (
                    <House size={14} strokeWidth={2.6} />
                  ) : (
                    <MapPin size={14} strokeWidth={2.6} />
                  )}
                </span>
                {hud.dest.ahead < 30 ? (
                  <span>
                    {hud.dest.label === 'Home' ? 'Home' : 'Your destination'} is on your <b>{hud.dest.side}</b>
                  </span>
                ) : (
                  <span>
                    {hud.dest.label} on the <b>{hud.dest.side}</b> · {fmtDist(hud.dest.ahead)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {hud && !inApp && (
        <div className="d3-bottom">
          {/* Play and speed drive the simulation; following GPS in the app, they only take room. */}
          {!(inApp && gps) && (
            <>
              <button
                className="d3-btn"
                onClick={() => setPlaying(!playing)}
                aria-label={playing ? 'Pause' : 'Play'}
                disabled={gps}
              >
                {playing ? <Pause size={20} /> : <Play size={20} />}
              </button>
              <button className="d3-btn" onClick={() => setRate(rate >= 4 ? 1 : rate * 2)} disabled={gps}>
                {rate}×
              </button>
            </>
          )}
          <div className="d3-stats">
            <b>{Math.round(hud.speed * 2.237)}</b> mph
            <span>
              {fmtDist(hud.remainingM)} · {Math.max(1, Math.round(hud.remainingM / cruiseMs() / 60))} min
            </span>
          </div>
          <button className={`d3-btn ${view ? 'on' : ''}`} onClick={() => setView(view ? 0 : 1)} aria-label="Camera">
            <Video size={20} />
          </button>
          <button
            className={`d3-btn ${gps ? 'on' : ''}`}
            onClick={async () => {
              if (!gps) {
                if (!(await locate('follow'))) return
                ctl.current.startWatch?.()
              }
              setGps(!gps)
            }}
            aria-label="Follow GPS"
          >
            <Crosshair size={20} />
          </button>
          <a className="d3-btn" href={import.meta.env.BASE_URL} aria-label="Exit">
            <X size={20} />
          </a>
        </div>
      )}
      {hud && (scrubbable || debug) && (
        <input
          className="d3-scrub"
          type="range"
          min={0}
          max={Math.round(hud.m + hud.remainingM)}
          value={Math.round(hud.m)}
          onChange={(e) => (ctl.current.seek = Number(e.target.value))}
          aria-label="Position along the route"
        />
      )}
      {debug && hud && (
        <div className="d3-debug">
          {hud.fps} fps · {hud.chunksPending} chunks queued
        </div>
      )}
    </div>
  )
}
