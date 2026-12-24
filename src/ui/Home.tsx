import { Callout } from './Callout.tsx'
import { AskDialog } from './Ask.tsx'
import { Button } from './Button.tsx'
import { ScreenHeader } from './ScreenHeader.tsx'
import {
  Ban,
  CarFront,
  CircleAlert,
  CircleCheck,
  CircleDollarSign,
  FileQuestion,
  Flag,
  LocateOff,
  MapPinned,
  Sparkles,
} from 'lucide-react'
import { MARK_AREAS } from '../engine/cells.ts'
import {
  BellRing,
  CalendarClock,
  House,
  LocateFixed,
  MapPin,
  Route as RouteIcon,
  SlidersHorizontal,
} from 'lucide-react'
import welcomeMap from './brand/welcome-map.svg'
import { reachTable, zoneRings } from './zoneRings.ts'
import type { BlockFace, Dataset } from '../engine/types.ts'
import type { FeatureCollection, LineString } from 'geojson'
import type * as maplibregl from 'maplibre-gl'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { holdUpdate } from './appUpdate.ts'
import { haversineMeters, type LngLat } from '../engine/geo.ts'
import type { Route, RouteStop } from '../engine/router.ts'
import { driveSteps, type DriveStep } from '../engine/steps.ts'
import { bearing, bearingAt, clearUntil, locateOnLine, overpassLayers, sliceLine } from '../engine/line.ts'
import {
  addFix,
  isDrivingSpeed,
  isOffRoute,
  locateOnRoute,
  ON_ROUTE_M,
  rerouteWaitMs,
  type TrackFix,
} from '../engine/reroute.ts'
import { alongSegment, nearestFace } from '../engine/snap.ts'
import { loadPrebaked, savePrebaked, useParking } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { BRAND, INK, MUTED } from './colors.ts'
import { CAR_CURB_COLOR, carStage } from './carStage.ts'
import { blockFaceGeoJSON, curbCompass, ensureSpot, faceMidpoint, streetsPending, type FaceStyle } from './dataset.ts'
import { DriveGuide } from './DriveGuide.tsx'
import {
  DATA_NOTE,
  NO_SWEEP_LINE,
  REASON_LABEL,
  blockSpan,
  fmtMeter,
  fmtRule,
  fmtRunway,
  fmtStretchEnd,
  fmtTime,
  fmtWalk,
  fmtWhen,
} from './format.ts'
import { MapView } from './MapView.tsx'
import { ParkedCard } from './ParkedCard.tsx'
import { AlertsPanel } from './AlertsPanel.tsx'
import { FindSpot, type FindRequest } from './FindSpot.tsx'
import { TripPanel } from './TripPanel.tsx'
import { postScene } from '../dev/mockGps.ts'
import { setHomeHooks, simEvent } from '../dev/sim/bus.ts'
import { ParkFlow } from './ParkFlow.tsx'
import { PlaceSearch } from './PlaceSearch.tsx'
import { Sheet } from './Sheet.tsx'
import { StatsPage } from './StatsPage.tsx'
import { TabBar } from './TabBar.tsx'
import { setTab, useTabs } from './tabs.ts'
import { YouPage } from './YouPage.tsx'
import { DEFAULT_FIND, plan, PlanError, planErrorText } from './planner.ts'
import { AT_CAR_M, geoPermission, locate, phoneDistanceFrom, useGeoPermission } from './location.ts'
import { Wordmark } from './Logo.tsx'
import { useAutoPark } from './useAutoPark.ts'
import { clearOpenDrive, dismissParkGuess, loadOpenDrive, useParkGuess } from './useParkGuess.ts'
import { forgottenSpot, guessFace } from '../engine/parkGuess.ts'
import { useViewSwitch } from './useViewSwitch.ts'
import { RouteReveal, type RevealChoice, type RouteChange } from './RouteReveal.tsx'
import { HomeSetup } from './HomeSetup.tsx'
import { isFirstRoute } from './firstRoute.ts'
import { VictoryLap } from './VictoryLap.tsx'
import { ReminderAsk } from './ReminderAsk.tsx'
import { AccountAsk } from './AccountAsk.tsx'
import { devAccountAsk, requireAccount } from './account.ts'
import { SavedToastText } from './SavedToast.tsx'
import { toast } from './toast.ts'
import { reminderStepFor, resumePush } from './reminderFlow.ts'
import { deadlineFor, faceLabel, parkCar } from './parkActions.ts'
import { ReportSheet } from './ReportSheet.tsx'
import { useLaunch } from './launch.ts'
import { currentDrive, endDrive, startDrive, track } from './analytics.ts'
import { WaitForCar } from './WaitForCar.tsx'
import { uuid } from './device.ts'
import { buildLap, type Lap } from '../engine/lap.ts'
import { PARK_SLOPE_CENTER } from '../engine/geo.ts'
import type { ParkedCar } from '../store/parking.ts'
import { useDataset, useWalkZones } from './useDataset.ts'
import { cameraAhead } from '../engine/cameras.ts'
import { useNow } from './useNow.ts'
import { cameraLine, devCamera, devCameraIndex, useCameras } from './cameras.ts'
import { useVoiceGuide } from './useVoiceGuide.ts'
import { voiceOn } from './voice.ts'

// Dev only: `?film` takes the drawer off the 3D drive, for recording the landing page's clips.
const film = import.meta.env.DEV && new URLSearchParams(location.search).has('film')
// Dev only: `?panel=alerts` opens Reminders over Home, `?panel=trip` the trip screen; `?panel=settings` the You tab,
// and `?panel=privacy` the privacy note in it.
const devPanel = import.meta.env.DEV ? new URLSearchParams(location.search).get('panel') : null
// Dev only: `?build=first` or `?build=short` makes the next route build the first one (it explains each step) or a
// later one, whatever this browser has seen.
const devBuild = import.meta.env.DEV ? new URLSearchParams(location.search).get('build') : null
// Dev only: `?parked=calm|due|late` saves a spot near home and sets its move time a day out, 42 minutes out or 10
// minutes past, to see Home in each state; add `&map` to open the spot on the full map. `?parked=norules` saves it on
// the nearest block side with no rules on file.
const devParked = import.meta.env.DEV ? new URLSearchParams(location.search).get('parked') : null
// Dev only: `?norules=tap` opens the nearest block side to home with no rules on file, as if tapped on the map;
// `?norules=save` opens Save spot on it.
// Dev only: `?carpick` (with `?parked=calm`) plans the route from the car and taps My car is somewhere else on its review.
const devCarPick = import.meta.env.DEV && new URLSearchParams(location.search).has('carpick')
const devNoRules = import.meta.env.DEV ? new URLSearchParams(location.search).get('norules') : null
// Dev only: `?nosweep=tap|save|parked` treats that same side as in an area with no sweeping (markNoSweepAreas), then
// opens it, opens Save spot on it, or parks there. Park Slope has none of its own. The router's copy doesn't change.
const devNoSweep = import.meta.env.DEV ? new URLSearchParams(location.search).get('nosweep') : null

/**
 * A block side with no rules on file: dashed gray, brighter than the quiet lines of blocks Dodger has read, so it
 * reads as unknown rather than as a plain street.
 */
const UNKNOWN_CURB: FaceStyle = { color: BRAND.unknown, opacity: 0.6, dashed: true }

// three.js and the street scene load only when you first switch a drive to 3D.
const SIDE_ORDER = ['west', 'north', 'east', 'south']
const DriveView3D = lazy(() => import('../drive3d/DriveView.tsx').then((m) => ({ default: m.DriveView })))

export function Home() {
  const prefs = usePrefs()
  const ds = useDataset()
  const walk = useWalkZones(ds, prefs.home, prefs.zones, MARK_AREAS ? prefs.paintedCells : {})
  const [selected, setSelected] = useState<string | null>(null)
  /** Extra screens: route options in a drive; Reminders over the parked car or home. */
  const [panel, setPanel] = useState<'options' | 'alerts' | 'trip' | null>(() =>
    devPanel === 'alerts' || devPanel === 'trip' ? devPanel : null,
  )
  /** The tab bar's page: Home, Stats or You (settings). */
  const { tab, youKey } = useTabs()
  const [route, setRoute] = useState<Route | null>(null)
  const [busy, setBusy] = useState(false)
  /** The route being built, shown for a few seconds before a drive starts (RouteReveal). */
  const [reveal, setReveal] = useState<{
    id: number
    start: LngLat
    target: LngLat
    route: Route | null
    req: FindRequest
    revising: boolean
    /** The first route build: each step says more about what it's doing. */
    explain: boolean
    /** Back from Route options with nothing changed: the route shows already drawn. */
    instant?: boolean
    /** Start was tapped: the drive takes over under the fade. */
    leaving?: boolean
  } | null>(null)
  // The reveal owns the camera and the screen until Start. A drive already going (planning again from its options)
  // stays out of the way: no following the car, no 3D view keeping the map at street level, no old route underneath.
  const held = !!reveal && !reveal.leaving
  const revealChoice = useRef<(c: RevealChoice) => void>(() => {})
  const revealId = useRef(0)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  /** Where the current drive was planned from (you, the car or home), so the map can start you there without GPS. */
  const [driveFrom, setDriveFrom] = useState<LngLat | null>(null)
  /** Find a spot before the map is up, away from the car: waits until you're at it, or Cancel. */
  const [awayAsk, setAwayAsk] = useState<{ at: LngLat; go: (start: false | { from?: LngLat }) => void } | null>(null)
  // A new version waits until the route or drive ends (appUpdate.ts).
  useEffect(() => holdUpdate('route', !!route || !!reveal), [route, reveal])
  /** What the current drive was planned for; null for a preview, which never reroutes. */
  const [request, setRequest] = useState<FindRequest | null>(null)
  const [rerouting, setRerouting] = useState(false)
  /** The last reroute failed: say so, and try again. */
  const [rerouteFailed, setRerouteFailed] = useState(false)
  // Curbs checked on this drive, across reroutes and extra stretches, so a new plan doesn't send you back to them.
  const checked = useRef(new Set<string>())
  /** Show the whole drive ahead instead of just the next stretch. */
  const [showFull, setShowFull] = useState(false)
  /** When the current drive started, to time how long finding a spot takes. */
  const [searchStartedAt, setSearchStartedAt] = useState<number | null>(null)
  const [nearMode, setNearMode] = useState<'home' | 'other'>('home')
  const [near, setNear] = useState<LngLat | null>(null)
  const [nearLabel, setNearLabel] = useState<string | null>(null)
  const [focus, setFocus] = useState<LngLat | null>(null)
  /** Somewhere else to park near: from search (with its name) or a tap on the map. */
  const pickNear = (p: LngLat, label: string | null = null) => {
    setNear(p)
    setNearLabel(label)
  }
  const [error, setError] = useState<string | null>(null)
  const car = useParking((s) => s.car)
  const moves = useParking((s) => s.history)
  /** The victory lap after saving a spot from a drive: the drive replayed, then the score and how long you're good for. */
  const [lap, setLap] = useState<{ lap: Lap; car: ParkedCar } | null>(null)
  /**
   * Just saved a spot: the reminders ask when this device hasn't answered it yet, then the Victory Lap when the spot
   * came from a drive, then a toast over the parked card. Either step is skipped when it doesn't apply.
   */
  const [after, setAfter] = useState<{
    car: ParkedCar
    lap: Lap | null
    stage: 'ask' | 'lap'
  } | null>(null)
  const finishAfter = () => {
    setAfter(null)
    toast({
      content: <SavedToastText />,
      onTap: () => {
        setTab('home')
        setPanel('alerts')
      },
      tapLabel: 'Open reminders',
    })
  }
  /** After Save spot: what comes next, given where the spot came from and what this device said about reminders. */
  // Dev only: ?first=account opens the account ask over Home.
  const [devAsk, setDevAsk] = useState(devAccountAsk)
  // The account was asked for before the save (ParkFlow, accountGate.ts), so straight on to the reminders.
  const afterSave = async (lap: Lap | null) => {
    const parked = useParking.getState().car
    if (!parked) return
    afterAccount(parked, lap)
  }
  const afterAccount = (parked: ParkedCar, lap: Lap | null) => {
    const step = reminderStepFor(parked)
    if (step === 'silent') void resumePush()
    if (step === 'ask') setAfter({ car: parked, lap, stage: 'ask' })
    else if (lap) setAfter({ car: parked, lap, stage: 'lap' })
    else finishAfter()
  }
  useLaunch()
  // A drive leaves the map heading-up (south can end up on top); back to north-up once it's over.
  const driving = !!route
  useEffect(() => {
    if (!driving && map && (map.getBearing() !== 0 || map.getPitch() !== 0))
      map.easeTo({ bearing: 0, pitch: 0, duration: 600 })
  }, [driving, map])
  const [parking, setParking] = useState<{
    point: LngLat | null
    faceId: string | null
    locating: boolean
    /** The streets where the car was tapped or found are still loading. */
    loading?: boolean
    /** Not here? was tapped: the next tap on the map places the car. */
    moving?: boolean
    /**
     * Dodger noticed a likely park and is asking (useParkGuess): when the car stopped, whether it's after the fact,
     * and where to look on the map when no block was guessed.
     */
    guess?: { since: number; later: boolean; near?: LngLat }
    /**
     * Set while GPS (or the map data around a given point) may still fill this sheet in. A tap on the map, Cancel or
     * a new Save spot drops it, so a fix that arrives late never replaces a block picked by hand (DODGER-209).
     */
    fillId?: number
    /**
     * My car is somewhere else, from the route review: the sheet asks where the car is (here, search or a tap), and
     * saving it plans the route again from there (`relocateDone`). Back returns to the route review as it was.
     */
    relocate?: boolean
    /** Where I am now got no fix (blocked, or no signal): the sheet says so. */
    noFix?: boolean
  } | null>(null)
  /** Hands the route review the car's new spot after My car is somewhere else, or null for Back. */
  const relocateDone = useRef<(at: LngLat | null) => void>(() => {})
  const geo = useGeoPermission()
  // Auto-park only watches GPS once location is allowed; it never opens the system prompt on its own.
  const auto = useAutoPark(!car && !parking && geo === 'granted')
  /** This looks wrong, opened from a tapped block. */
  const [reporting, setReporting] = useState<BlockFace | null>(null)
  /** Parked: the spot on the full map, opened from the spot on Home. */
  const [mapOpen, setMapOpen] = useState(() => import.meta.env.DEV && new URLSearchParams(location.search).has('map'))
  // The minute clock, for the car's color on the full map and a tapped block's move time.
  const clock = useNow()

  // Opening a reminder link (?route=A or ?route=B) shows the route pre-baked when the car was parked.
  const openPrebaked = async (which: 'A' | 'B') => {
    if (!(await requireAccount('drive'))) return
    const pre = await loadPrebaked()
    const current = useParking.getState().car
    if (!current) return setError('No route saved for this spot. Tap Find a spot to plan one.')
    if (!pre || pre.carId !== current.id) {
      // A car that came from another phone, or a route that couldn't be planned at Save spot: plan one now.
      const mode = which === 'A' ? 'max' : 'quick'
      const fresh = await plan(prefs, {
        start: current.at,
        startAt: new Date(),
        mode,
        near: prefs.home ? null : current.at,
      }).catch(() => null)
      return fresh ? setRoute(fresh) : setError('No route saved for this spot. Tap Find a spot to plan one.')
    }
    if (pre[which].path) return setRoute(pre[which])
    // Saved before drives had step-by-step legs: plan it again from the car, for the same time, and keep that.
    const fresh = await plan(prefs, { start: current.at, startAt: pre.startAt, mode: which === 'A' ? 'max' : 'quick' })
    await savePrebaked({ ...pre, [which]: fresh })
    setRoute(fresh)
  }
  const [linkedRoute] = useState<'A' | 'B' | null>(() => {
    const which = new URLSearchParams(location.search).get('route')
    return which === 'A' || which === 'B' ? which : null
  })
  useEffect(() => {
    if (!linkedRoute) return
    // Wait for the parking store to load from IndexedDB before matching the route to the car.
    const go = () => {
      history.replaceState(null, '', location.pathname)
      void openPrebaked(linkedRoute)
    }
    if (useParking.persist.hasHydrated()) go()
    else return useParking.persist.onFinishHydration(go)
    // openPrebaked only reads stores; run once per link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedRoute])

  const byId = useMemo(() => new Map(ds?.blockFaces.map((b) => [b.id, b]) ?? []), [ds])
  /** `guess`: the block to assume when there's no GPS fix (the guide's current stop). */
  /** Counts taps and fixes, so streets that finish loading only place the car for the latest one. */
  const placeSeq = useRef(0)
  /** Park near where? → Where I am now: bumped when a place is picked by hand, so a late fix is dropped. */
  const nearFill = useRef(0)
  const startParking = async (at?: LngLat, guess?: string) => {
    const seq = ++placeSeq.current
    const relocating = !!parking?.relocate
    // Where I am now or a search from My car is somewhere else keeps that sheet's mode.
    setParking((s) => ({ point: null, faceId: null, locating: !at, fillId: seq, relocate: s?.relocate }))
    const p = at ?? (await locate('park'))
    if (seq !== placeSeq.current) return
    // Make sure the streets around the car are in: still loading on a fresh open, or somewhere new.
    if (p && streetsPending(p)) setParking((s) => s && { ...s, locating: false, loading: true })
    const data = p ? await ensureSpot(p).catch(() => ds) : ds
    if (seq !== placeSeq.current) return
    const hit = p && data ? nearestFace(data, p) : null
    const g = !hit && guess && data ? data.blockFaces.find((f) => f.id === guess) : undefined
    const next =
      g && data
        ? { point: faceMidpoint(data, g.segment), faceId: g.id, locating: false }
        : { point: hit ? p : null, faceId: hit?.face.id ?? null, locating: false }
    // Only while nothing was picked by hand in the meantime and the sheet is still this one (not cancelled).
    setParking((prev) => (prev?.fillId === seq ? { ...next, relocate: prev.relocate, noFix: !p } : prev))
    // Where’s your car? → Where I am now: the map was left on the route, so bring the found block into view, as a
    // search does. Back bumps placeSeq, so a fix after it moves nothing.
    if (relocating && !at && next.point) setFocus(next.point)
  }
  // A tap on the map moves the car to that block. GPS is often a block off, so the tap always wins; a new block asks
  // for its side again (ParkFlow), so a stray tap can't save the wrong spot unnoticed. A tap where the streets haven't
  // loaded yet waits for them rather than finding nothing.
  const pickForParking = (p: LngLat, faceId?: string) => {
    const seq = ++placeSeq.current
    const id = faceId ?? (ds ? nearestFace(ds, p)?.face.id : undefined)
    if (id)
      return setParking((s) => ({ point: p, faceId: id, locating: false, guess: s?.guess, relocate: s?.relocate }))
    // No block in this render's streets: ask the tile store, which may have them already (loaded, not yet drawn) or
    // fetch them. Never drop the tap: a GPS fix still on its way is ignored from here on (DODGER-209).
    const pending = streetsPending(p)
    setParking((s) => s && { ...s, locating: false, loading: pending, fillId: undefined })
    const done = (data: Dataset | null) => {
      if (seq !== placeSeq.current) return
      const hit = data ? nearestFace(data, p) : null
      setParking(
        (s) =>
          s &&
          (hit
            ? { point: p, faceId: hit.face.id, locating: false, guess: s.guess, relocate: s.relocate }
            : { ...s, loading: false }),
      )
    }
    ensureSpot(p).then(done, () => done(null))
  }

  const parkingFace = parking?.faceId ? byId.get(parking.faceId) : null
  const parkingAlongM =
    parkingFace && parking?.point && ds ? alongSegment(ds, parkingFace.segment, parking.point) : undefined
  // Both curbs of the block being saved, west or north side first, for the driver to pick one.
  const parkingSides = useMemo(() => {
    if (!ds || !parkingFace) return []
    return (['L', 'R'] as const)
      .map((side) => byId.get(`${parkingFace.segment}${side}`))
      .filter((f) => !!f)
      .map((f) => ({ face: f, label: curbCompass(ds, f) }))
      .sort((a, b) => SIDE_ORDER.indexOf(a.label) - SIDE_ORDER.indexOf(b.label))
  }, [ds, parkingFace, byId])
  const stopById = useMemo(() => new Map(route?.stops.map((s) => [s.faceId, s]) ?? []), [route])
  const routeFaces = useMemo(() => route?.stops.map((s) => s.faceId) ?? [], [route])
  // The drive as stops in driving order; the guide shows one at a time.
  const steps = useMemo(() => (route && ds ? driveSteps(route, ds, prefs.zones) : []), [route, ds, prefs.zones])
  const [guide, setGuide] = useState<{ route: Route; at: number; list: boolean } | null>(null)
  const at = guide && guide.route === route ? Math.min(guide.at, Math.max(0, steps.length - 1)) : 0
  const showList = !!guide && guide.route === route && guide.list
  const setStep = (i: number) => route && setGuide({ route, at: i, list: false })
  const current = steps[at]
  const scoreByFace = useMemo(() => new Map(steps.flatMap((st) => st.sides.map((x) => [x.faceId, x.score]))), [steps])
  useFollowDrive(route, steps, at, setStep)

  // Parked and walked off without Save spot: ask during the drive when it looks parked, or the next time the app opens.
  const openGuess = (spot: { at: LngLat | null; since: number; near?: LngLat }, later: boolean, faces: string[]) => {
    const f = spot.at && ds ? guessFace(ds, spot.at, faces) : null
    setParking({
      point: f ? spot.at : null,
      faceId: f?.id ?? null,
      locating: false,
      guess: { since: spot.since, later, near: spot.near ?? spot.at ?? undefined },
    })
    track('park_guess_shown', {
      when: later ? 'later' : 'drive',
      block_guessed: !!f,
      minutes_since_stop: Math.round((Date.now() - spot.since) / 60_000),
    })
  }
  useParkGuess(!!route && !!request && searchStartedAt != null && !parking, car?.id ?? null, routeFaces, (spot) =>
    openGuess(spot, false, routeFaces),
  )
  const askForgotten = useRef<() => void>(() => {})
  useEffect(() => {
    askForgotten.current = () => {
      if (!ds || parking || reveal) return
      const d = loadOpenDrive()
      const spot = forgottenSpot(d, useParking.getState().car?.id ?? null, Date.now())
      if (spot && d) openGuess(spot, true, d.faces)
      else if (!route) clearOpenDrive()
    }
  })
  // On opening the app, and on coming back to it after a while with a drive still open (the phone was locked).
  useEffect(() => {
    if (!ds) return
    const ask = () => askForgotten.current()
    const unhydrated = useParking.persist.hasHydrated() ? (ask(), null) : useParking.persist.onFinishHydration(ask)
    let hiddenAt = 0
    const onVisible = () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > RESUME_ASK_MS) ask()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      unhydrated?.()
      document.removeEventListener('visibilitychange', onVisible)
    }
    // Once the streets are first in, not each time more load around the car mid-drive (dataset.ts grows it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!ds])
  const [sheetH, setSheetH] = useState(0)
  // Asking whether you parked: the map shows that block (or where the phone was last seen) above the sheet, with the
  // drive and the old spot out of the way, whether the app just opened or a drive was left open.
  const guessFrame = useMemo<LngLat[] | undefined>(() => {
    if (!parking?.guess || !ds) return undefined
    const f = parking.faceId ? byId.get(parking.faceId) : undefined
    const nodes = f ? ds.segments[f.segment].nodes : null
    if (nodes) return [ds.nodes[nodes[0]], ds.nodes[nodes[nodes.length - 1]]]
    return parking.guess.near ? [parking.guess.near] : undefined
  }, [parking, ds, byId])
  const rings = useMemo(
    () => (ds && walk && prefs.home ? zoneRings(reachTable(ds, walk, prefs.home), prefs.zones) : undefined),
    [ds, walk, prefs.home, prefs.zones],
  )

  const faces = useMemo(() => {
    if (!ds || !walk) return undefined
    return blockFaceGeoJSON(ds, (id) => {
      const w = walk.get(id)!
      const b = byId.get(id)!
      if (parking)
        return id === parking.faceId
          ? { color: INK.white, width: 3 }
          : b.disqualified === 'noData'
            ? UNKNOWN_CURB
            : b.disqualified
              ? null
              : { color: MUTED, opacity: 0.6 }
      // The car's spot on the full map: its side in the parked card's color, so the map says where you are and why.
      if (mapOpen && car && id === car.faceId)
        return {
          color: car.noRules ? BRAND.unknown : CAR_CURB_COLOR[carStage(car.deadline, clock.getTime())],
          width: 4,
        }
      if (w.zone === 'out' || (w.zone === 'red' && !prefs.expandRed && w.paint !== 'always')) return null
      // No sign data: dashed gray, so an unknown curb doesn't look like an empty street. Medians, plazas and other
      // curbs nobody parks on get the muted no-parking line like any other curb that's never offered.
      if (b.disqualified) {
        // The tapped side stands out like any picked one, dashed when nothing is on file for it.
        if (id === selected) return { color: INK.white, width: 2.4, dashed: b.disqualified === 'noData' }
        return b.disqualified === 'noData' ? UNKNOWN_CURB : { color: MUTED, opacity: 0.5 }
      }
      if (route) {
        const s = stopById.get(id)
        // Guided drive: no curbs at all; the card's left and right boxes say what to look for.
        if (route.path) return null
        if (!s) return { color: MUTED, opacity: 0.25 }
        return { color: MUTED, width: id === selected ? 2.4 : 1, opacity: 0.35 }
      }
      // Outside a drive, curbs stay quiet: the rings around home say how far, the streets just where you can park.
      // The picked curb is white, like the parked one: the rings already say which walk band it's in.
      return id === selected ? { color: INK.white, width: 2.4 } : { color: MUTED, width: 1, opacity: 0.35 }
    })
  }, [ds, walk, byId, prefs.expandRed, route, stopById, selected, parking, mapOpen, car, clock])

  // The leg to drive now and the route beyond it, bright with arrows, fading out before it overlaps itself.
  // Older saved routes lack legs: show all of it.
  const routeLine = useMemo<FeatureCollection<LineString> | undefined>(() => {
    if (!route || route.polyline.length < 2) return undefined
    const line = (kind: string, coordinates: LngLat[], fade = 1) =>
      coordinates.length > 1
        ? [
            {
              type: 'Feature' as const,
              properties: { kind, fade },
              geometry: { type: 'LineString' as const, coordinates },
            },
          ]
        : []
    if (!current || !route.path) return { type: 'FeatureCollection', features: line('leg', route.polyline) }
    // Draw ahead until the route runs into a part already on screen (a crossing, or a street driven again), and fade
    // out just before it: overlapping lines are what make a back-and-forth sweep hard to read. The leg to the current
    // stop is always drawn whole.
    const clear = clearUntil(route.polyline, current.fromM, route.totalM)
    const solidEnd = Math.max(current.toM, clear - FADE_M)
    const fade = clear > solidEnd ? line('next', sliceLine(route.polyline, solidEnd, clear)) : []
    return {
      type: 'FeatureCollection',
      features: [...fade, ...line('leg', sliceLine(route.polyline, current.fromM, solidEnd))],
    }
  }, [route, current])

  const { me, driving: atDrivingSpeed } = useMyPosition(!!route)
  // Once a drive is under way (moving at driving speed, or on the route), the phone is the car: plans start from it,
  // not from where the car was parked. Before that, they start at the parked car. Stays on until the drive ends.
  const [inCar, setInCar] = useState(false)
  if (!route && inCar) setInCar(false)
  if (route && request && atDrivingSpeed && !inCar) setInCar(true)
  /** Where a plan made now starts, while a drive is open: you, once you're in the car. */
  const phoneStart = route && request && inCar && me ? me : null
  // Route options shows over the map, not the street: the map takes the tap for somewhere else, and opening options
  // right after a route doesn't wait on the street being built.
  const show3d = !!route?.path && !!current && !parking && prefs.driveView === '3d' && panel !== 'options'
  const { leaving3d, held3d, onAlong3d, switchView, chase } = useViewSwitch({
    map,
    route,
    held,
    show3d,
    frame: guessFrame,
    inset: sheetH,
  })
  // Fetch the street's code while the route is drawn, so Start driving doesn't wait for it the first time.
  useEffect(() => {
    if (reveal && prefs.driveView === '3d') void import('../drive3d/DriveView.tsx')
  }, [reveal, prefs.driveView])

  // The whole drive from the current stop on, in layers that pass over each other where it doubles back.
  const full = useMemo(() => {
    if (!showFull || !route?.path || !current) return null
    const layers = overpassLayers(route.polyline, current.fromM, route.totalM).map(([a, b]) =>
      sliceLine(route.polyline, a, b),
    )
    const pts = layers.flat()
    const lngs = pts.map((p) => p[0])
    const lats = pts.map((p) => p[1])
    const box: LngLat[] = [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ]
    return { layers, box }
  }, [showFull, route, current])

  // Heading-up camera on the stretch ahead: from where you are (once you're on the route) to the end of this leg.
  // Until you've joined the route, the car shows where you are (or where the drive was planned from, without GPS),
  // turned toward a marked start, with a dashed line to it; the first view keeps both in frame.
  const follow = useMemo(() => {
    if (!route?.path || !current) return null
    const hit = me ? locateOnRoute(route.polyline, me, current.fromM, current.toM) : null
    const onRoute = !!hit && hit.offM < ON_ROUTE_M
    const fromM = onRoute ? Math.min(Math.max(current.fromM, hit.alongM), current.toM) : current.fromM
    const ahead = sliceLine(route.polyline, fromM, Math.max(current.toM, fromM + 120))
    // Until you've joined the route the car is where the drive starts (the parked car); where your phone is doesn't
    // count until you're driving. Then the phone is the car.
    const origin = onRoute ? null : inCar && me ? me : driveFrom
    const legStart = ahead[0]
    const gap = origin ? haversineMeters(origin, legStart) : Infinity
    // Farther than this, you're somewhere else entirely: show the leg on its own.
    const near = gap < 800
    return {
      bearing: bearingAt(route.polyline, Math.min(fromM + 5, current.toM)),
      points: onRoute ? [me!, ...ahead] : origin && near ? [origin, ...ahead] : ahead,
      progressM: onRoute ? hit.alongM : null,
      hit,
      car: onRoute
        ? // On the route, the car sits on the road and points along it.
          {
            at: sliceLine(route.polyline, hit.alongM, hit.alongM + 1)[0],
            heading: bearingAt(route.polyline, hit.alongM),
          }
        : origin && near
          ? { at: origin, heading: gap > 12 ? bearing(origin, legStart) : bearingAt(route.polyline, fromM) }
          : null,
      approach: origin && near && gap > 12 ? [origin, legStart] : null,
      start: onRoute ? null : legStart,
    }
  }, [route, current, me, driveFrom, inCar])

  // Off the route for a few seconds (a wrong turn, a blocked street): plan again from here, for the same goal,
  // leaving out the blocks already checked. Before you've joined the route that only counts while driving
  // (reroute.ts): walking to the car isn't leaving it, but driving somewhere else entirely is.
  const [joined, setJoined] = useState<Route | null>(null)
  if (route && follow?.progressM != null && joined !== route) setJoined(route)
  if (route && request && joined === route && !inCar) setInCar(true)
  // Driven to the end of the last block without parking: ask whether to keep looking, once per route. Driving on past
  // the end isn't "off the route" then, so it doesn't plan again by itself.
  const [endedOn, setEndedOn] = useState<Route | null>(null)
  const reachedEnd =
    !!route && !!current && at === steps.length - 1 && follow?.progressM != null && follow.progressM >= current.toM - 3
  if (reachedEnd && endedOn !== route) setEndedOn(route)
  const ended = !!route && endedOn === route
  useEffect(() => {
    if (!endedOn) return
    const d = currentDrive()
    track('route_end_reached', {
      route_id: d?.routeId ?? null,
      view: usePrefs.getState().driveView,
      minutes_driving: d ? Math.round((Date.now() - d.startedAt) / 60_000) : null,
    })
  }, [endedOn])
  const offRoute =
    !!follow && !!me && !!request && !ended && isOffRoute(follow.hit, { joined: joined === route, driving: inCar })
  // A suspected camera ahead on the route (DODGER-252): one quiet line on the drive card, once you're on the route.
  const cameras = useCameras(!!route?.path, ds)
  // Bus lanes count only in their hours.
  const camNow = useNow()
  const camAtM = follow?.progressM ?? (devCamera && current ? current.fromM : null)
  const camIndex = devCamera && route?.path && camAtM != null ? devCameraIndex(devCamera, route.path, camAtM) : cameras
  const camera =
    route?.path && camIndex && camAtM != null && !offRoute && !ended
      ? cameraAhead(route.path, camIndex, camAtM, camNow)
      : null
  const cameraKey = camera ? `${camera.site.seg}|${camera.site.dir}|${camera.site.kind}` : null
  const camerasSaid = useRef(new Set<string>())
  useEffect(() => {
    if (!cameraKey || !camera) return
    const d = currentDrive()
    // Once per camera per drive, whatever reroutes happen.
    const k = `${d?.routeId ?? ''}|${cameraKey}`
    if (camerasSaid.current.has(k)) return
    camerasSaid.current.add(k)
    track('camera_heads_up_shown', {
      route_id: d?.routeId ?? null,
      kind: camera.site.kind,
      fixed: camera.site.kind === 'busLane' ? !!camera.site.fixed : null,
      view: usePrefs.getState().driveView,
    })
    // camera changes with every GPS fix; the key says when it's another camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraKey])
  // Spoken guidance (DODGER-258): the next turn, the block ahead, reroutes, cameras and the end, in map and 3D alike.
  useVoiceGuide(
    route && request && (!reveal || reveal.leaving)
      ? {
          routeId: routeKey(route),
          steps,
          at,
          progressM: follow?.progressM ?? null,
          offRoute,
          rerouting,
          ended,
          camera: camera && cameraKey ? { key: cameraKey, text: cameraLine(camera) } : null,
          noSweep: (id) => !!byId.get(id)?.noSweep,
        }
      : null,
  )
  const checkedSoFar = (upTo: number) => {
    for (const st of steps.slice(0, upTo)) for (const x of st.sides) checked.current.add(x.faceId)
    return [...checked.current]
  }
  const replan = useRef<() => void>(() => {})
  const lastReroute = useRef<{ at: LngLat; t: number } | null>(null)
  /** Reroutes failed in a row, for the wait before the next try (4, 8, 16, then 30 s). */
  const failures = useRef(0)
  /** Bumped after each try while off the route, so the next one gets scheduled. */
  const [rerouteTick, setRerouteTick] = useState(0)
  const routeNow = useRef(route)
  useEffect(() => {
    routeNow.current = route
    replan.current = () => {
      if (!route || !request || !me || rerouting) return
      // Planning again from the same spot soon after gives the same answer (a start a little way off any street, say).
      // After a while, or a failed plan, it tries again: stopped just past a new route's start, the route never gets
      // joined and you'd otherwise be left off it with no new plan.
      const last = lastReroute.current
      if (last && haversineMeters(last.at, me) < 40 && Date.now() - last.t < SAME_SPOT_RETRY_MS) return
      lastReroute.current = { at: me, t: Date.now() }
      if (__SIM__) simEvent('reroute_start', { at: me })
      const from = route
      const wasJoined = joined === route
      setRerouting(true)
      plan(prefs, { ...request, start: me, startAt: new Date(), skipFaces: checkedSoFar(at) })
        .then((r) => {
          // Ended, or planned again some other way, while this ran: leave that alone.
          if (routeNow.current !== from) return
          // Nothing legal from here: keep the route you have, say so, and try again from wherever you get to.
          if (!r.stops.length) throw new PlanError('No blocks from here')
          failures.current = 0
          setDriveFrom(me)
          setRerouteFailed(false)
          setRoute(r)
          track('route_rerouted', {
            route_id: currentDrive()?.routeId ?? null,
            joined: wasJoined,
            stops: r.stops.length,
          })
        })
        .catch((e) => {
          lastReroute.current = null
          failures.current++
          if (routeNow.current === from) setRerouteFailed(true)
          track('route_reroute_failed', {
            route_id: currentDrive()?.routeId ?? null,
            failure_reason: e instanceof PlanError ? e.message.slice(0, 100) : 'unexpected',
          })
        })
        .finally(() => setRerouting(false))
    }
  })
  if (rerouteFailed && !offRoute) setRerouteFailed(false)
  useEffect(() => {
    if (__SIM__ && route) simEvent(offRoute ? 'off_route' : 'on_route')
  }, [offRoute, route])
  useEffect(() => {
    if (!offRoute) failures.current = 0
  }, [offRoute])

  const [extending, setExtending] = useState(false)
  // Drives are planned a short stretch at a time; at the end, plan the next one from here.
  const extendRoute = () => {
    if (!route || !request) return
    setExtending(true)
    setError(null)
    track('route_extended', { route_id: currentDrive()?.routeId ?? null, source: ended ? 'end_prompt' : 'last_stop' })
    plan(prefs, {
      ...request,
      start: me ?? route.polyline.at(-1)!,
      startAt: new Date(),
      skipFaces: checkedSoFar(steps.length),
    })
      .then((r) => setRoute(r))
      .catch((e) => setError(planErrorText(e, 'Couldn’t plan more blocks. Try again.')))
      .finally(() => setExtending(false))
  }
  // Off the route for REROUTE_AFTER_MS: plan again, and keep trying while still off it (after a failed plan, or after
  // driving on past a new route without taking it). After failures, wait longer each time: 4, 8, 16, then 30 s.
  useEffect(() => {
    if (!offRoute || rerouting) return
    const wait = rerouteWaitMs(failures.current)
    const id = setTimeout(() => {
      replan.current()
      setRerouteTick((k) => k + 1)
    }, wait)
    return () => clearTimeout(id)
  }, [offRoute, route, rerouting, rerouteTick])

  useEffect(() => {
    // Dev only: the drive's line, for scripts that drive it (scripts/dev/filmDrive.mjs).
    if (import.meta.env.DEV) (window as unknown as { __route?: unknown }).__route = route?.polyline ?? null
    if (import.meta.env.DEV)
      postScene({
        route: routeLine ?? null,
        polyline: route?.polyline ?? null,
        home: prefs.home ?? null,
        car: car?.at ?? null,
      })
  }, [routeLine, route, prefs.home, car])

  /** The route on show when Route options opened from its preview: Back from options shows it again. */
  const preview = useRef<{ start: LngLat; route: Route; req: FindRequest } | null>(null)

  /** `again` shows a route already planned (back from Route options) instead of planning one. */
  const findParking = async (first: FindRequest, again?: { start: LngLat; route: Route }) => {
    // Past the free day, signed out: a route needs the free account (accountGate.ts). A new plan mid-drive, or the same
    // plan shown again (Back from Route options), doesn't ask.
    if (!route && !again && !(await requireAccount('route'))) return
    preview.current = null
    setBusy(true)
    setError(null)
    // Read now, not from this render: home may have been set a moment ago (Park near where?).
    const home = usePrefs.getState().home
    track('route_requested', { mode: first.mode, near_other: !!first.near, later: first.startAt != null })
    try {
      // With a spot saved, the drive starts at the car, wherever you are now (walking to it, say). With none, driving
      // now starts where you are, and a preview for later from home. With a car, location is only asked for while
      // undecided, so the drive can follow you; a denied answer doesn't stop the plan.
      const later = first.startAt != null
      // Mid-drive, once you're in the car, the phone is the car: a new plan (Route options, Try again) starts there.
      const inCarAt = !again && !later ? phoneStart : null
      const ask = !again && !later && !inCarAt && (!car || geoPermission() === 'prompt')
      // Not parked, location only picks where the drive starts: the ask says so (a parked drive starts at the car).
      const here = ask ? await locate(car ? 'route' : 'start') : null
      let start = again?.start ?? inCarAt ?? car?.at ?? here ?? home!
      // Plan straight away, but let the route-building moment play out, then hold the route for a look. A change
      // offered there plans again from the same start, with a shorter build.
      let req = first
      let planned: Route
      let then: 'drive' | 'options' | 'elsewhere' = 'drive'
      /** Back from My car is somewhere else: show this route again, already drawn. */
      let keep: Route | null = null
      let routeId = ''
      /** Where the phone was when Head to your car saw it driving. */
      let drivingFrom: LngLat | undefined
      for (let revising = false; ; revising = true) {
        const target = req.near ?? home!
        const reuse = keep ?? (!revising && again ? again.route : null)
        keep = null
        const explain = !revising && !reuse && (devBuild ? devBuild === 'first' : isFirstRoute(car, moves))
        setReveal({
          id: ++revealId.current,
          start,
          target,
          route: reuse,
          req,
          revising: revising || !!reuse,
          explain,
          instant: !!reuse,
        })
        const choice = new Promise<RevealChoice>((r) => (revealChoice.current = r))
        const startAt = req.startAt ?? new Date()
        planned =
          reuse ??
          (await plan(usePrefs.getState(), {
            start,
            startAt,
            mode: req.mode,
            target: req.target,
            near: req.near,
            metered: req.metered,
          }))
        setReveal((v) => v && { ...v, route: planned })
        routeId = uuid()
        track('route_generated', {
          route_id: routeId,
          mode: req.mode,
          near_other: !!req.near,
          revision: revising,
          stops: planned.stops.length,
          route_distance_km: Math.round(planned.totalM / 100) / 10,
        })
        // Without the map yet there's no route card to start from, so the wait for the car happens here.
        if (!map && car && !later) {
          const m = await phoneDistanceFrom(car.at)
          if (m != null && m > AT_CAR_M) {
            const went = await new Promise<false | { from?: LngLat }>((go) => setAwayAsk({ at: car.at, go }))
            if (!went) {
              setReveal(null)
              return
            }
            drivingFrom = went.from
          }
        }
        const c: RevealChoice = map ? await choice : { kind: 'start' }
        if (!map) setReveal(null)
        if (c.kind === 'start') {
          drivingFrom ??= c.from
          setReveal((v) => v && { ...v, leaving: true })
          break
        }
        if (c.kind === 'cancel') {
          setReveal(null)
          return
        }
        // The saved spot is wrong: ask where the car is (here, a search or a tap on the map), save it there, and plan
        // again from it. Back shows this route again as it was.
        if (c.id === 'carmoved') {
          const shown = planned
          const at = await new Promise<LngLat | null>((go) => {
            relocateDone.current = go
            setReveal(null)
            if (car) setFocus(car.at)
            setParking({ point: null, faceId: null, locating: false, relocate: true })
          })
          if (at) start = at
          else keep = shown
          continue
        }
        const next = changeRequest(c.id, req)
        if (next) {
          req = next
          continue
        }
        // Somewhere else, or more options: the drive opens with Route options showing.
        then = c.id === 'elsewhere' ? 'elsewhere' : 'options'
        setReveal(null)
        break
      }
      // Head to your car saw you driving: you're in the car already, somewhere else. Plan from the phone now, so the drive
      // doesn't open on a route from the old spot. If that fails, the drive reroutes from the phone in a few seconds.
      if (drivingFrom) {
        const fromPhone = await plan(usePrefs.getState(), {
          start: drivingFrom,
          startAt: new Date(),
          mode: req.mode,
          target: req.target,
          near: req.near,
          metered: req.metered,
        }).catch(() => null)
        if (fromPhone?.stops.length) {
          planned = fromPhone
          start = drivingFrom
        }
        setInCar(true)
      }
      setDriveFrom(start)
      setRoute(planned)
      setRequest(later ? null : req)
      checked.current = new Set()
      // Route options from the preview: nothing has started yet. Back shows the preview again.
      const driving = then === 'drive' && !later
      if (then !== 'drive') preview.current = { start, route: planned, req }
      setSearchStartedAt(driving ? Date.now() : null)
      if (driving) startDrive(routeId)
      if (driving) track('drive_started', { route_id: routeId, mode: req.mode, view: prefs.driveView, voice: voiceOn() })
      if (then === 'elsewhere') setNearMode('other')
      setPanel(then === 'drive' ? null : 'options')
    } catch (e) {
      setReveal(null)
      setError(planErrorText(e, 'Couldn’t plan a route. Try again.'))
      track('route_generation_failed', {
        mode: first.mode,
        later: first.startAt != null,
        failure_reason: e instanceof PlanError ? e.message.slice(0, 100) : 'unexpected',
      })
    } finally {
      setBusy(false)
    }
  }

  /** The request a ready-made change asks for, or null for one that opens Route options instead. */
  const changeRequest = (id: string, req: FindRequest): FindRequest | null => {
    if (id === 'closer') return { ...req, mode: 'quick', target: null }
    if (id === 'longest') return { ...req, mode: 'max', target: null }
    if (id === 'meters' || id === 'nometers') return { ...req, metered: id === 'meters' }
    return null
  }

  /** Ready-made changes for a drawn route: the requests people make most, offered as one tap each. */
  const routeChanges = (req: FindRequest): RouteChange[] => {
    const meters: RouteChange = req.metered
      ? { id: 'nometers', label: 'Skip metered spots', icon: CircleDollarSign }
      : { id: 'meters', label: 'I’m OK with meters', icon: CircleDollarSign }
    return [
      // On an errand, meters are the change people want most.
      ...(req.near ? [meters] : []),
      ...(req.mode !== 'quick'
        ? [{ id: 'closer', label: req.near ? 'Keep it closer to there' : 'Keep it closer to home', icon: House }]
        : []),
      ...(req.mode !== 'max' ? [{ id: 'longest', label: 'Find the longest stay', icon: CalendarClock }] : []),
      ...(car && !req.startAt ? [{ id: 'carmoved', label: 'My car is somewhere else', icon: CarFront }] : []),
      ...(req.near ? [] : [meters]),
      { id: 'elsewhere', label: 'Park near somewhere else', icon: MapPin },
      { id: 'options', label: 'Route options', icon: SlidersHorizontal },
    ]
  }

  // Dev only: ?carpick (see devCarPick): Find a spot from the car, then My car is somewhere else once the route shows.
  const carPicked = useRef(false)
  useEffect(() => {
    if (!devCarPick || carPicked.current || !map || !ds || !car) return
    carPicked.current = true
    const id = setTimeout(() => void findParking(DEFAULT_FIND), 500)
    return () => clearTimeout(id)
    // Once, when the map, data and car are in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!map, !!ds, !!car])
  const carPickTapped = useRef(false)
  useEffect(() => {
    if (!devCarPick || carPickTapped.current || !reveal?.route || reveal.leaving) return
    carPickTapped.current = true
    revealChoice.current({ kind: 'change', id: 'carmoved' })
  }, [reveal])

  // Dev only: ?plan=<lat>,<lng> (see App.tsx) opens the route view from home once the map is up, with no location ask.
  const [planLink] = useState(() => import.meta.env.DEV && new URLSearchParams(location.search).has('plan'))
  useEffect(() => {
    if (!planLink || !map || !ds) return
    history.replaceState(null, '', location.pathname)
    const id = setTimeout(() => void findParking({ ...DEFAULT_FIND, startAt: new Date() }))
    return () => clearTimeout(id)
    // Once per link, when the map and data are ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planLink, map, !!ds])

  /**
   * Find a spot, from Home (parked or not): straight into a drive near home with the usual choices; Options in the
   * drive changes them.
   */
  const startDefault = async () => {
    // Past the free day, signed out: the account first, before anything else opens (HomeSetup included).
    if (!(await requireAccount('route'))) return
    // No home yet (the first run is car first): set home once, then plan for it. Somewhere else comes later, on the route.
    if (!prefs.home) return setNearAsk(true)
    setNearMode('home')
    void findParking(DEFAULT_FIND)
  }
  /** Find a spot for a trip (trip mode), from the trip screen over Home or in You. */
  const findForTrip = (req: FindRequest) => {
    setPanel(null)
    setTab('home')
    void findParking(req)
  }
  /** Where's home? (HomeSetup), on Find a spot with no home set. */
  const [nearAsk, setNearAsk] = useState(false)
  const findNearPlace = (p: LngLat, label: string | null) => {
    setNearAsk(false)
    setNearMode('other')
    pickNear(p, label)
    void findParking({ ...DEFAULT_FIND, near: p })
  }

  // Find a spot is open with "Somewhere else" picked: a tap on the map sets where you're headed.
  const choosingNear = nearMode === 'other' && !!route && panel === 'options' && !parking && !selected

  const face = selected ? byId.get(selected) : null
  // Home is a page of its own over the map; the map shows for a drive, saving a spot, a tapped curb or the spot itself.
  const onHome = !route && !parking && !selected && !reveal && !(mapOpen && car)
  const sheetOpen = !onHome || panel === 'alerts' || panel === 'trip'
  // The tab bar: only on the three pages, never over a sheet, a drive, Save spot or what follows it.
  const showTabs = onHome && !sheetOpen && !nearAsk && !after && !lap && !awayAsk
  const carFace = car ? byId.get(car.faceId) : undefined
  const carSide = ds && carFace ? curbCompass(ds, carFace) : null
  const stop = selected ? stopById.get(selected) : null
  const info = selected ? walk?.get(selected) : null

  // The drive simulator (sim.html, src/dev/sim/): what it can do and see. Compiled out of production builds.
  useEffect(() => {
    if (!__SIM__) return
    setHomeHooks({
      find: (mode) => void findParking({ ...DEFAULT_FIND, mode }),
      parkNear: async (p) => {
        if (!ds) return null
        // The nearest side with signs, else the nearest any curb, within 250 m.
        const near = ds.blockFaces
          .filter((b) => b.disqualified !== 'notParking')
          .map((b) => ({ b, d: haversineMeters(p, faceMidpoint(ds, b.segment)) + (b.rules.length ? 0 : 150) }))
          .sort((x, y) => x.d - y.d)[0]
        if (!near || near.d > 250) return null
        await parkCar(near.b, faceMidpoint(ds, near.b.segment), undefined, walk?.get(near.b.id))
        return faceLabel(near.b)
      },
      state: () => ({
        route,
        reveal: !!reveal && !reveal.leaving,
        revealReady: !!reveal?.route && !reveal.leaving,
        offRoute,
        rerouting,
        ended,
        parking: parking ? (parking.guess ? 'guess' : 'save') : 'none',
        busy,
        error,
      }),
    })
  })

  // Dev only: `?drive=3d` or `?drive=map` plans a drive from the car (or home) and opens it in that view, skipping the
  // route reveal; add `&end` to open it at the end of the route, where it offers to keep looking. src/dev/driveLink.ts
  // skips onboarding for it.
  useEffect(() => {
    const q = import.meta.env.DEV && ds ? new URLSearchParams(location.search) : null
    const v = q?.get('drive')
    if (v !== '3d' && v !== 'map') return
    prefs.set({ driveView: v })
    const start = car?.at ?? prefs.home ?? PARK_SLOPE_CENTER
    void plan(prefs, { ...DEFAULT_FIND, start, startAt: new Date() }).then((r) => {
      setRoute(r)
      setRequest(DEFAULT_FIND)
      if (!q?.has('end')) return
      setGuide({ route: r, at: r.stops.length, list: false })
      setEndedOn(r)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!ds])

  // Dev only: `?saved=drive` plans a real drive from home, saves its fourth stop as if you'd parked there after three
  // minutes, and runs what comes after Save spot (the reminders ask, the lap, the toast); `?saved=hand` saves the same
  // block without a drive. Pair with ?push= and ?choice= (push.ts) to see each case.
  useEffect(() => {
    const how = import.meta.env.DEV && ds ? new URLSearchParams(location.search).get('saved') : null
    if (how !== 'drive' && how !== 'hand') return
    history.replaceState(null, '', location.pathname + location.search.replace(/[?&]saved=\w+/, '').replace(/^&/, '?'))
    const start = prefs.home ?? PARK_SLOPE_CENTER
    void plan(prefs, { ...DEFAULT_FIND, start, startAt: new Date() }).then(async (r) => {
      const i = Math.min(3, r.stops.length - 1)
      const stop = r.stops[i]
      const face = stop && byId.get(stop.faceId)
      if (!face) return
      const at = faceMidpoint(ds!, face.segment)
      const fromDrive = how === 'drive'
      const reached = driveSteps(r, ds!, prefs.zones).find((st) => st.toM >= stop.atM)
      const score = reached?.sides.find((x) => x.faceId === face.id)?.score
      await parkCar(
        face,
        at,
        undefined,
        walk?.get(face.id),
        undefined,
        fromDrive ? (score ?? 80) : undefined,
        fromDrive ? 3 : undefined,
      )
      const parked = useParking.getState().car
      void afterSave(fromDrive && parked ? buildLap(r, parked.at, byId, reached) : null)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!ds])

  // Dev only: `?norules=tap|save` (see devNoRules) opens the nearest block side to home with no rules on file, and
  // `?nosweep=tap|save|parked` (see devNoSweep) the same side as if in an area with no sweeping.
  useEffect(() => {
    const mode = devNoSweep ?? devNoRules
    if (!import.meta.env.DEV || !ds || !walk || (mode !== 'tap' && mode !== 'save' && mode !== 'parked')) return
    const home = prefs.home ?? PARK_SLOPE_CENTER
    const near = ds.blockFaces
      .filter((b) => b.disqualified === 'noData')
      .map((b) => ({ b, d: haversineMeters(home, faceMidpoint(ds, b.segment)) }))
      .sort((x, y) => x.d - y.d)[0]?.b
    if (!near) return
    const at = faceMidpoint(ds, near.segment)
    if (devNoSweep) {
      near.noSweep = true
      near.disqualified = null
    }
    // After this render, once the map has the data to frame.
    const id = setTimeout(() => {
      setFocus(at)
      if (mode === 'tap') setSelected(near.id)
      else if (mode === 'save') setParking({ point: at, faceId: near.id, locating: false })
      else void parkCar(near, at, undefined, walk.get(near.id))
    }, 0)
    return () => clearTimeout(id)
    // Once, when the data is in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds, !!walk])

  // Dev only: `?parked=calm|due|late|norules` (see devParked) parks at the nearest block side to home that has signs,
  // or for norules the nearest with no rules on file.
  useEffect(() => {
    const kinds = ['calm', 'due', 'late', 'norules']
    if (!import.meta.env.DEV || !ds || !walk || !devParked || !kinds.includes(devParked)) return
    const home = prefs.home ?? PARK_SLOPE_CENTER
    const norules = devParked === 'norules'
    const near = ds.blockFaces
      .filter((b) => (norules ? b.disqualified === 'noData' : !b.disqualified && b.rules.length))
      .map((b) => ({ b, d: haversineMeters(home, faceMidpoint(ds, b.segment)) }))
      .sort((x, y) => x.d - y.d)[0]?.b
    if (!near) return
    void parkCar(near, faceMidpoint(ds, near.segment), undefined, walk.get(near.id)).then(() => {
      if (norules) return
      const offset = { calm: 26 * 60, due: 42, late: -10 }[devParked as 'calm' | 'due' | 'late']
      useParking.getState().updateCar({ deadline: new Date(Date.now() + offset * 60_000), deadlineKind: 'cleaning' })
    })
    // Once, when the data is in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!ds, !!walk])

  // Dev only: `?lap` plans a real drive from home and plays the Victory Lap as if you'd parked at its fourth stop;
  // `?lap=hard` parks at the last stop after a 47-minute search with a poor score, to see the calm version.
  useEffect(() => {
    if (!import.meta.env.DEV || !ds || !new URLSearchParams(location.search).has('lap')) return
    const start = prefs.home ?? PARK_SLOPE_CENTER
    void plan(prefs, { ...DEFAULT_FIND, start, startAt: new Date() }).then((r) => {
      const hard = new URLSearchParams(location.search).get('lap') === 'hard'
      const stop = r.stops[hard ? r.stops.length - 1 : Math.min(3, r.stops.length - 1)]
      const face = stop && byId.get(stop.faceId)
      if (!face) return
      const at = faceMidpoint(ds, face.segment)
      const fake: ParkedCar = {
        id: 'lap-demo',
        at,
        faceId: face.id,
        place: [face.name, blockSpan(face)].filter(Boolean).join(', '),
        parkedAt: new Date(),
        deadline: stop.nextTicket,
        deadlineKind: null,
        walkMinutes: stop.walkMinutes,
        runwayHours: stop.runwayHours,
        hasPhoto: false,
        score: hard ? 44 : 87,
        searchMinutes: hard ? 47 : 6,
      }
      setLap({ lap: buildLap(r, at, byId), car: fake })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!ds])

  return (
    <div
      className={`app${showTabs ? ' with-tabs' : ''}${reveal ? ' revealing' : ''}${reveal?.instant ? ' reveal-instant' : ''}${held ? ' reveal-held' : ''}${film && prefs.driveView === '3d' && route ? ' film3d' : ''}`}
    >
      {reveal && ds && map && (
        <RouteReveal
          key={reveal.id}
          map={map}
          ds={ds}
          zones={prefs.zones}
          start={reveal.start}
          target={reveal.target}
          route={reveal.route}
          revising={reveal.revising}
          changes={routeChanges(reveal.req)}
          onChoose={(c) => revealChoice.current(c)}
          onExit={() => setReveal(null)}
          explain={reveal.explain}
          instant={reveal.instant}
          car={car && !reveal.req.startAt ? reveal.start : null}
        />
      )}
      {awayAsk && (
        <WaitForCar
          car={awayAsk.at}
          onArrive={(from) => {
            awayAsk.go({ from })
            setAwayAsk(null)
          }}
          onCancel={() => {
            awayAsk.go(false)
            setAwayAsk(null)
          }}
        />
      )}
      {nearAsk && (
        <HomeSetup
          start="home"
          overlay
          doneLabel="Plan my route"
          onBack={() => setNearAsk(false)}
          onDone={() => {
            setNearAsk(false)
            setNearMode('home')
            void findParking(DEFAULT_FIND)
          }}
          onHere={async () => {
            // Location asks in the app first; without it, stay here for Home or Somewhere else.
            const id = ++nearFill.current
            const here = await locate('route')
            // A place picked while the fix was coming wins over it.
            if (here && nearFill.current === id) findNearPlace(here, null)
          }}
          onSomewhere={(p) => {
            nearFill.current++
            findNearPlace(p.at, p.title)
          }}
        />
      )}
      {lap && <VictoryLap lap={lap.lap} car={lap.car} ds={ds} onDone={() => setLap(null)} />}
      {devAsk && <AccountAsk car={car} surface="after_save" onDone={() => setDevAsk(false)} />}
      {after?.stage === 'ask' && car && (
        <ReminderAsk car={car} onDone={() => (after.lap ? setAfter({ ...after, stage: 'lap' }) : finishAfter())} />
      )}
      {after?.stage === 'lap' && after.lap && (
        <VictoryLap lap={after.lap} car={after.car} ds={ds} onDone={() => finishAfter()} />
      )}
      <MapView
        home={prefs.home}
        car={route || reveal || guessFrame ? null : car?.at}
        me={held && reveal ? (me ?? reveal.start) : (follow?.car?.at ?? me ?? reveal?.start)}
        onMap={setMap}
        held={held}
        still={show3d}
        meHeading={held ? null : (follow?.car?.heading ?? null)}
        approach={full || held || guessFrame ? null : follow?.approach}
        start={full || held || guessFrame ? null : follow?.start}
        follow={full || guessFrame ? null : follow}
        followKey={routeKey(route)}
        frame={
          guessFrame ??
          (full
            ? full.box
            : car && prefs.home && !route && !parking && !selected && !panel
              ? [prefs.home, car.at]
              : undefined)
        }
        fullRoute={held ? null : full?.layers}
        carActive={!!car && !route && !parking && !selected}
        faces={faces}
        rings={!route && !parking && !reveal && !(mapOpen && car) ? rings : undefined}
        route={full || held || guessFrame ? undefined : routeLine}
        bottomInset={sheetH}
        dest={nearMode === 'other' ? near : null}
        lastSeen={parking?.guess && !parking.faceId ? parking.guess.near : null}
        focus={focus}
        onFaceClick={(id, p) => (parking ? pickForParking(p, id) : choosingNear ? pickNear(p) : setSelected(id))}
        onMapClick={(p) => (parking ? pickForParking(p) : choosingNear ? pickNear(p) : setSelected(null))}
      />
      {show3d && (
        <Suspense fallback={<div className="d3 in-app" style={{ bottom: Math.max(0, sheetH - 24) }} />}>
          <DriveView3D
            // The street is built for one route: a new one (rerouted, extended) builds it again, so the street and the
            // drive card follow the same stops.
            key={routeKey(route)}
            leaving={leaving3d}
            held={held3d}
            onAlong={onAlong3d}
            cam={chase}
            route={route}
            at={at}
            from={me ?? driveFrom}
            gps={!!me}
            near={nearMode === 'other' ? near : null}
            bottomInset={film ? 0 : sheetH}
          />
        </Suspense>
      )}
      {auto.prompt && !parking && (
        <AskDialog
          icon={CarFront}
          tone="go"
          title="Parked here?"
          titleId="auto-park-title"
          actions={
            <>
              <Button
                variant="primary"
                size="lg"
                block
                onClick={() => {
                  const p = auto.prompt!
                  auto.dismiss()
                  void startParking(p)
                }}
              >
                Save spot
              </Button>
              <Button variant="quiet" onClick={auto.dismiss}>
                Not parked
              </Button>
            </>
          }
        />
      )}
      {onHome && tab === 'stats' && <StatsPage />}
      {onHome && tab === 'you' && <YouPage key={youKey} car={car} ds={ds} walk={walk} onTripFind={findForTrip} />}
      {onHome && tab === 'home' && (
        <main className="home-page">
          {car ? (
            <ParkedCard
              car={car}
              ds={ds}
              face={carFace}
              side={carSide}
              onFind={startDefault}
              busy={busy}
              error={error}
              onAlerts={() => setPanel('alerts')}
              onMap={() => setMapOpen(true)}
              onTrip={() => setPanel('trip')}
              walkMinutes={carFace && walk ? walk.get(carFace.id)?.minutes : null}
            />
          ) : (
            <>
              <div className="home-cover" aria-hidden="true">
                <img src={welcomeMap} alt="" />
              </div>
              <h1 className="home-title">No spot saved</h1>
              <ul className="home-how">
                <li>
                  <span className="fr-ic">
                    <RouteIcon size={20} />
                  </span>
                  <span>
                    <b>Find a spot</b> plans one drive past the blocks with the longest stay.
                  </span>
                </li>
                <li>
                  <span className="fr-ic">
                    <BellRing size={20} />
                  </span>
                  <span>
                    <b>Save where I parked</b> gives you a move time and reminders before the sweep.
                  </span>
                </li>
              </ul>
              <div className="home-grow" />
              {error && <Callout tone="alert" icon={CircleAlert} title={error} />}
              <div className="home-buttons">
                <Button variant="primary" size="lg" block disabled={busy || !ds} onClick={startDefault}>
                  {busy ? 'Planning…' : 'Find a spot'}
                </Button>
                <Button variant="secondary" size="lg" block onClick={() => startParking()}>
                  Save where I parked
                </Button>
              </div>
            </>
          )}
        </main>
      )}
      <div className={`topbar${onHome ? ' on-page' : ''}`} hidden={!!route}>
        <Wordmark />
      </div>
      {showTabs && <TabBar />}
      {sheetOpen && (
        <Sheet
          fixed={!!route && !parking && !selected}
          screen={
            parking
              ? 'park'
              : selected
                ? `face:${selected}`
                : route
                  ? `route:${showList ? 'list' : at}`
                  : panel === 'alerts' || panel === 'trip'
                    ? panel
                    : car
                      ? 'car'
                      : 'home'
          }
          onInset={setSheetH}
        >
          {parking ? (
            <ParkFlow
              face={parking.faceId ? (byId.get(parking.faceId) ?? null) : null}
              point={parking.point}
              alongM={parkingAlongM}
              walk={parking.faceId ? walk?.get(parking.faceId) : undefined}
              locating={parking.locating}
              loading={!!parking.loading}
              routeScore={parking.faceId && !parking.relocate ? scoreByFace.get(parking.faceId) : undefined}
              // Search time and the lap only count a drive the phone actually followed.
              searchStartedAt={route && request && joined === route && !parking.relocate ? searchStartedAt : null}
              sides={parkingSides}
              onSide={(faceId) => setParking((p) => p && { ...p, faceId })}
              onMove={() => setParking((p) => p && { ...p, moving: true })}
              moving={!!parking.moving}
              guess={parking.guess && { since: new Date(parking.guess.since), later: parking.guess.later }}
              pickTitle={parking.relocate ? 'Where’s your car?' : undefined}
              pickExtra={
                parking.relocate ? (
                  <>
                    {parking.noFix && !parking.locating && (
                      <Callout tone="warn" icon={LocateOff} title="Couldn’t find your location">
                        Search for where you parked instead.
                      </Callout>
                    )}
                    {/* While it's finding you, a search or a tap still wins over the fix (DODGER-209). */}
                    {!parking.locating && (
                      <Button variant="secondary" block onClick={() => void startParking()}>
                        <LocateFixed size={18} aria-hidden />
                        Where I am now
                      </Button>
                    )}
                    <PlaceSearch
                      placeholder="Address or cross streets"
                      onPick={(pl) => {
                        setFocus(pl.at)
                        void startParking(pl.at)
                      }}
                    />
                  </>
                ) : undefined
              }
              pickHint={parking.relocate ? 'Or tap the block your car is on.' : undefined}
              cancelLabel={parking.relocate ? 'Back' : undefined}
              correct={parking.relocate}
              onCancel={() => {
                if (parking.moving) return setParking({ ...parking, moving: false })
                // My car is somewhere else: back to the route review, as it was. A fix or streets still on their way
                // change nothing.
                if (parking.relocate) {
                  placeSeq.current++
                  setParking(null)
                  return relocateDone.current(null)
                }
                // Still driving: forget this spot but keep the drive. Not parked, after the fact: forget the drive too,
                // unless it's still open on screen.
                if (parking.guess) {
                  track('park_guess_dismissed', { when: parking.guess.later ? 'later' : 'drive' })
                  if (parking.guess.later && !route) clearOpenDrive()
                  else dismissParkGuess()
                }
                setParking(null)
              }}
              onDone={() => {
                const parked = useParking.getState().car
                // My car is somewhere else: the route plans again from the spot just saved; the reminders are set.
                if (parking.relocate) {
                  setParking(null)
                  return relocateDone.current(parked?.at ?? null)
                }
                // Saved from a drive the phone followed: the lap replays it up to the stretch the guide was on. Saved by
                // hand, or with a route open but never driven (no GPS on it): no lap.
                const lap =
                  route && joined === route && parked && route.polyline.length > 1
                    ? buildLap(route, parked.at, byId, current ? { fromM: current.fromM, toM: current.toM } : undefined)
                    : null
                setParking(null)
                setRoute(null)
                setPanel(null)
                void afterSave(lap)
              }}
            />
          ) : face && info ? (
            <>
              <ScreenHeader title={face.name} onClose={() => setSelected(null)} />
              <p className="hint">
                {[
                  blockSpan(face),
                  `${ds ? curbCompass(ds, face) : face.side === 'L' ? 'left' : 'right'} side`,
                  fmtWalk(info.minutes),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {stop ? (
                <StopDetail stop={stop} face={face} />
              ) : (
                !face.disqualified &&
                !face.noSweep &&
                (() => {
                  const until = deadlineFor(face, clock).deadline
                  return (
                    <MoveFacts
                      until={until}
                      hours={until ? (until.getTime() - clock.getTime()) / 3600_000 : Infinity}
                    />
                  )
                })()
              )}
              {face.noSweep && (
                <Callout tone="good" icon={CircleCheck} title={NO_SWEEP_LINE}>
                  No sweeping signs on file here or nearby. Park as long as the posted signs allow.
                </Callout>
              )}
              {face.disqualified === 'noData' ? (
                // No timed rule matched this side: say so, and leave the judgment to the posted sign.
                <Callout tone="warn" icon={FileQuestion} title={REASON_LABEL.noData}>
                  Nothing on file says when this side is swept. Check the sign before you park. Routes leave it out.
                </Callout>
              ) : (
                face.disqualified && (
                  <Callout tone="alert" icon={Ban} title="Dodger skips this side">
                    {face.disqualified === 'notParking'
                      ? 'Not a place to park. No signs on file.'
                      : REASON_LABEL[face.disqualified]}
                  </Callout>
                )
              )}
              <p className="hint small footnote">{DATA_NOTE}</p>
              <Button variant="quiet" onClick={() => setReporting(face)}>
                <Flag size={16} aria-hidden /> This looks wrong
              </Button>
              {reporting && (
                <ReportSheet
                  place={faceLabel(reporting, ds ? curbCompass(ds, reporting) : undefined)}
                  faceId={reporting.id}
                  onClose={() => setReporting(null)}
                />
              )}
            </>
          ) : route && panel === 'options' ? (
            <FindSpot
              near={near}
              nearMode={nearMode}
              onNearMode={setNearMode}
              nearLabel={nearLabel}
              onNearPick={(p) => {
                pickNear(p.at, p.title)
                setFocus(p.at)
              }}
              busy={busy}
              disabled={!ds}
              error={error}
              onPlan={(r) => findParking(r)}
              onBack={() => {
                const p = preview.current
                setPanel(null)
                if (!p) return
                setRoute(null)
                void findParking(p.req, p)
              }}
              initial={request}
            />
          ) : route ? (
            <DriveGuide
              steps={steps}
              at={at}
              byId={byId}
              showList={showList}
              onStep={setStep}
              onShowList={(list) => setGuide({ route, at, list })}
              // The drive already knows where the car is: no fresh fix to wait for (locate() can take seconds).
              onPark={(faceId) => void startParking(follow?.car?.at ?? me ?? undefined, faceId)}
              onEnd={() => {
                clearOpenDrive()
                const d = endDrive()
                if (d && request)
                  track('route_follow_abandoned', {
                    route_id: d.routeId,
                    minutes_driving: Math.round((Date.now() - d.startedAt) / 60_000),
                    progress_km: follow?.progressM != null ? Math.round(follow.progressM / 100) / 10 : null,
                  })
                setRoute(null)
              }}
              onOptions={() => setPanel('options')}
              view={{ kind: leaving3d ? 'map' : prefs.driveView, onChange: switchView }}
              fullRoute={route.path && current ? { on: showFull, onToggle: () => setShowFull((v) => !v) } : undefined}
              progressM={follow?.progressM}
              headsUp={camera ? cameraLine(camera) : null}
              onMore={request ? extendRoute : undefined}
              extending={extending}
              ended={ended}
              retry={
                request
                  ? {
                      farther: !prefs.expandRed,
                      shorter: request.mode !== 'max',
                      onRetry: (change) => {
                        if (change === 'farther') prefs.set({ expandRed: true })
                        void findParking(change === 'shorter' ? { ...request, mode: 'max', target: null } : request)
                      },
                    }
                  : undefined
              }
              notice={
                rerouting
                  ? 'Off the route. Finding a new way…'
                  : rerouteFailed
                    ? 'Couldn’t find a new way. Trying again…'
                    : offRoute
                      ? 'Off the route'
                      : error
              }
            />
          ) : panel === 'alerts' ? (
            <AlertsPanel car={car} onBack={() => setPanel(null)} />
          ) : panel === 'trip' ? (
            <TripPanel car={car} ds={ds} walk={walk} from="car" onBack={() => setPanel(null)} onFind={findForTrip} />
          ) : car ? (
            <>
              <ScreenHeader title={carFace?.name ?? 'Your spot'} onBack={() => setMapOpen(false)} />
              <p className="hint">
                {carFace ? blockSpan(carFace) || car.place : car.place}
                {carSide && ` · ${carSide} side`}
              </p>
              {car.deadline && car.deadline.getTime() > clock.getTime() && (
                <MoveFacts until={car.deadline} hours={(car.deadline.getTime() - clock.getTime()) / 3600_000} />
              )}
            </>
          ) : null}
        </Sheet>
      )}
    </div>
  )
}

function StopDetail({ stop, face }: { stop: RouteStop; face: BlockFace }) {
  return (
    <>
      {stop.stretch && (
        <Callout tone="warn" icon={MapPinned} title={`Park ${fmtStretchEnd(stop.stretch, face)}`}>
          The rest of this block has {stop.stretch.avoided.map(fmtRule).join('; ')}.
        </Callout>
      )}
      {stop.justSweptUntil && (
        <Callout tone="good" icon={Sparkles} title="Just swept">
          Stay in the car until {fmtTime(stop.justSweptUntil)}, then it’s good.
        </Callout>
      )}
      {stop.meter && (
        <Callout tone="warn" icon={CircleDollarSign} title="Metered: pay to park">
          {fmtMeter(stop.meter)}
        </Callout>
      )}
      <MoveFacts until={stop.nextTicket} hours={stop.runwayHours} />
    </>
  )
}

/** How long a block stays legal and until when, in the parked card's words (DODGER-237). */
function MoveFacts({ until, hours }: { until: Date | null; hours: number }) {
  return (
    <dl className="countdown-facts flat">
      <div>
        <dt>Good for</dt>
        <dd>{fmtRunway(hours)}</dd>
      </div>
      <div>
        <dt>Good until</dt>
        <dd>{until ? fmtWhen(until) : '—'}</dd>
      </div>
    </dl>
  )
}

/** The part of a polyline between `fromM` and `toM` meters from its start. */
/** Still off the route near where the last reroute started: try again after this long. */
const SAME_SPOT_RETRY_MS = 15_000

/** Away from the app this long with a drive open, and coming back asks whether you parked. */
const RESUME_ASK_MS = 10 * 60_000

/** While driving, the route fades out over this many meters before it would overlap itself. */
const FADE_M = 60

/**
 * While a drive is open, move the guide forward once GPS shows the car has driven past the current block: the next
 * leg lights up as you reach it. Only ever moves forward, and only when the car is on the route.
 */
function useFollowDrive(route: Route | null, steps: DriveStep[], at: number, setStep: (i: number) => void) {
  const latest = useRef({ steps, at, setStep })
  useEffect(() => {
    latest.current = { steps, at, setStep }
  })
  useEffect(() => {
    if (!route?.path || geoPermission() !== 'granted') return
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const { steps, at, setStep } = latest.current
        const cur = steps[at]
        if (!cur) return
        const p: LngLat = [pos.coords.longitude, pos.coords.latitude]
        // Only as far as the next stop: the drive passes some streets more than once (the car's own block, often).
        const horizon = steps[Math.min(at + 1, steps.length - 1)].toM
        let hit = locateOnLine(route.polyline, p, cur.fromM - 50, horizon)
        // Driven ahead to a later block (a different way there, say): that's progress too.
        if (!hit || hit.offM > 30) hit = locateOnLine(route.polyline, p, horizon)
        if (!hit || hit.offM > 30 || hit.alongM < cur.toM + 15) return
        const i = steps.findIndex((st) => st.toM >= hit.alongM)
        if (i > at) setStep(i)
      },
      undefined,
      { enableHighAccuracy: true, maximumAge: 2000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [route])
}

/** A key for each route object, so a view built for one route starts over for the next. */
const routeKeys = new WeakMap<Route, number>()
let lastRouteKey = 0
function routeKey(r: Route | null): number {
  if (!r) return 0
  let k = routeKeys.get(r)
  if (k === undefined) routeKeys.set(r, (k = ++lastRouteKey))
  return k
}

/** Where you are while a drive is open, for the blue dot, and whether you're moving at driving speed. */
function useMyPosition(active: boolean): { me: LngLat | null; driving: boolean } {
  const [state, setState] = useState<{ me: LngLat | null; driving: boolean }>({ me: null, driving: false })
  useEffect(() => {
    if (!active || geoPermission() !== 'granted') return
    let fixes: TrackFix[] = []
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const at: LngLat = [pos.coords.longitude, pos.coords.latitude]
        fixes = addFix(fixes, {
          at,
          t: pos.timestamp || Date.now(),
          speed: pos.coords.speed,
          acc: pos.coords.accuracy,
        })
        setState({ me: at, driving: isDrivingSpeed(fixes) })
      },
      undefined,
      { enableHighAccuracy: true, maximumAge: 2000 },
    )
    return () => {
      navigator.geolocation.clearWatch(id)
      setState({ me: null, driving: false })
    }
  }, [active])
  return state
}
