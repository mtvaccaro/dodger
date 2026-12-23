import { BellRing, ChevronRight, LocateFixed, LocateOff, Map as MapIcon, Route, Signpost, WifiOff } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { LngLat } from '../engine/geo.ts'
import type { Dataset } from '../engine/types.ts'
import { alongSegment, nearestFace } from '../engine/snap.ts'
import { useParking, type ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { accountsAvailable } from './account.ts'
import { track } from './analytics.ts'
import { blockFaceGeoJSON, curbCompass, ensureSpot, streetsPending } from './dataset.ts'
import { AndroidInstall, InstallGate } from './InstallGate.tsx'
import { geoPermission, locate } from './location.ts'
import welcomeMap from './brand/welcome-map.svg'
import { Logo } from './Logo.tsx'
import { MapView } from './MapView.tsx'
import { ParkFlow } from './ParkFlow.tsx'
import { canPromptInstall, inAppBrowser, installSkipped, isIOS, isStandalone } from './platform.ts'
import { PlaceSearch } from './PlaceSearch.tsx'
import { PrivacyNote } from './PrivacyNote.tsx'
import { Callout } from './Callout.tsx'
import { ReminderAsk } from './ReminderAsk.tsx'
import { reminderStepFor, resumePush } from './reminderFlow.ts'
import { SavedToastText } from './SavedToast.tsx'
import { toast } from './toast.ts'
import { useDataset } from './useDataset.ts'
import './onboarding.css'

/**
 * The first run, car first: Welcome says what Dodger does, then (iPhone in the browser) the install guide, then
 * where the car is, which side, and the reminders ask. Home and walk distance wait for the first Find a spot
 * (HomeSetup). Android offers install last, since Chrome and the installed app share storage there.
 */
export type OnboardStep = 'welcome' | 'install' | 'car' | 'pick' | 'account' | 'reminders' | 'android'
// account came after the others were numbered; it shows between pick and reminders.
const STEP_INDEX: Record<OnboardStep, number> = {
  welcome: 1,
  install: 2,
  car: 3,
  pick: 4,
  reminders: 5,
  android: 6,
  account: 7,
}
const SIDE_ORDER = ['west', 'north', 'east', 'south']
/** Block sides you can tap in the pick step: light gray, so they read against the dark map (MUTED nearly vanishes). */
const PICKABLE = '#7B8594'

/** iPhone in the browser, or any in-app browser: the install (or open-in-Safari) guide comes right after Welcome. */
const needsGate = () => ((isIOS && !isStandalone()) || inAppBrowser) && !installSkipped()

export function Onboarding({ initial = 'welcome' }: { initial?: OnboardStep }) {
  const ds = useDataset()
  const [step, setStep] = useState<OnboardStep>(initial)
  const [privacy, setPrivacy] = useState(false)
  /** The block being saved: where GPS or a tap put the car, and which curb. */
  const [spot, setSpot] = useState<{ point: LngLat | null; faceId: string | null; moving?: boolean }>({
    point: null,
    faceId: null,
  })
  const [locating, setLocating] = useState(false)
  /** The streets where the car was tapped or found are still loading. */
  const [loading, setLoading] = useState(false)
  /** Counts taps and fixes, so streets that finish loading only place the car for the latest one. */
  const placeSeq = useRef(0)
  /** Where a GPS fix put the car, for the map to fly to; taps on the map leave the camera alone. */
  const [fix, setFix] = useState<LngLat | null>(null)
  const [saved, setSaved] = useState<ParkedCar | null>(null)
  /** Use my location got no fix (blocked, no signal indoors, or the 8 s timeout): the pick step says so. */
  const [noFix, setNoFix] = useState(false)
  // Offline, the basemap can't load and the map is blank: the pick step says why instead of showing a black screen.
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    addEventListener('online', on)
    addEventListener('offline', off)
    return () => {
      removeEventListener('online', on)
      removeEventListener('offline', off)
    }
  }, [])
  // Welcome mentions the free day once, where the server offers accounts (the wall comes after it; accountGate.ts).
  const [accounts, setAccounts] = useState(false)
  useEffect(() => void accountsAvailable().then(setAccounts), [])

  // The walkthrough funnel: started, each step seen and finished, then done.
  const startedAt = useRef(0)
  const stepsDone = useRef(0)
  useEffect(() => {
    if (startedAt.current) return
    startedAt.current = Date.now()
    track('walkthrough_started', { entry_point: isStandalone() ? 'home_screen' : 'browser' })
  }, [])
  const lastViewed = useRef<OnboardStep | null>(null)
  useEffect(() => {
    if (lastViewed.current === step) return
    lastViewed.current = step
    track('walkthrough_step_viewed', { step_name: step, step_index: STEP_INDEX[step] })
  }, [step])
  const go = (next: OnboardStep, props: Record<string, string | boolean | null> = {}) => {
    stepsDone.current++
    track('walkthrough_step_completed', { step_name: step, step_index: STEP_INDEX[step], ...props })
    setStep(next)
  }

  const finish = (how: 'done' | 'skipped' = 'done') => {
    if (how === 'skipped') track('walkthrough_skipped', { step_name: step, step_index: STEP_INDEX[step] })
    else stepsDone.current++
    track('walkthrough_completed', {
      steps_completed_count: stepsDone.current,
      time_on_walkthrough_seconds: Math.round((Date.now() - startedAt.current) / 1000),
      parked: !!useParking.getState().car,
    })
    usePrefs.getState().set({ onboarded: true, welcomed: true })
    if (useParking.getState().car) toast({ content: <SavedToastText /> })
  }
  /** After the spot is saved and the account is settled: the reminders ask, when there's anything to ask. */
  const toReminders = (car: ParkedCar) => {
    const next = reminderStepFor(car)
    if (next === 'silent') void resumePush()
    if (next === 'ask') setStep('reminders')
    else afterReminders()
  }
  /** Reminders are settled (or there was nothing to ask): offer install on Android, else Home. */
  const afterReminders = () => {
    if (canPromptInstall() && !isStandalone()) setStep('android')
    else finish()
  }

  const byId = useMemo(() => new Map(ds?.blockFaces.map((b) => [b.id, b]) ?? []), [ds])
  const face = spot.faceId ? (byId.get(spot.faceId) ?? null) : null
  const alongM = face && spot.point && ds ? alongSegment(ds, face.segment, spot.point) : undefined
  const sides = useMemo(() => {
    if (!ds || !face) return []
    return (['L', 'R'] as const)
      .map((side) => byId.get(`${face.segment}${side}`))
      .filter((f) => !!f)
      .map((f) => ({ face: f, label: curbCompass(ds, f) }))
      .sort((a, b) => SIDE_ORDER.indexOf(a.label) - SIDE_ORDER.indexOf(b.label))
  }, [ds, face, byId])
  // Every curb quiet, the one being saved in white, so a tap on the map can move it.
  const faces = useMemo(
    () =>
      ds && step === 'pick'
        ? blockFaceGeoJSON(ds, (id) =>
            // The others drawn clearly enough to aim a tap at; the picked one in white.
            id === spot.faceId ? { color: '#ffffff', width: 3 } : { color: PICKABLE, width: 1.5, opacity: 0.55 },
          )
        : undefined,
    [ds, step, spot.faceId],
  )
  // Once a block is picked, only Not here? lets a tap move it: a stray tap can't send the car blocks away. A tap where
  // the streets haven't loaded yet waits for them rather than finding nothing.
  const pickAt = (p: LngLat, faceId?: string) => {
    if (spot.faceId && !spot.moving) return
    const seq = ++placeSeq.current
    const id = faceId ?? (ds ? nearestFace(ds, p)?.face.id : undefined)
    if (id) {
      setLoading(false)
      setLocating(false)
      return setSpot({ point: p, faceId: id })
    }
    if (!streetsPending(p)) return
    setLoading(true)
    const done = (data: Dataset | null) => {
      if (seq !== placeSeq.current) return
      setLoading(false)
      const hit = data ? nearestFace(data, p) : null
      if (hit) setSpot({ point: p, faceId: hit.face.id })
    }
    ensureSpot(p).then(done, () => done(null))
  }
  /** "Use my location": the in-product ask, then the system prompt; no fix means pick it on the map instead. */
  const useLocation = async () => {
    go('pick', { method: 'location' })
    const seq = ++placeSeq.current
    setLocating(true)
    setNoFix(false)
    const p = await locate('park')
    if (seq !== placeSeq.current) return
    setLocating(false)
    setNoFix(!p)
    // The streets there may not be loaded yet (a first visit, or anywhere outside the area the map opened on).
    if (p && streetsPending(p)) setLoading(true)
    const data = p ? await ensureSpot(p).catch(() => ds) : null
    if (seq !== placeSeq.current) return
    setLoading(false)
    const hit = p && data ? nearestFace(data, p) : null
    setSpot({ point: hit ? p : null, faceId: hit?.face.id ?? null })
    // Fly there even with no block found, so the map opens on the right streets to tap.
    if (p) setFix(p)
  }
  /** "Pick it on the map": with location already allowed, open the map where the phone is rather than Park Slope. */
  const pickOnMap = async () => {
    // Also drops a Use my location still waiting on its fix: the map is the choice now.
    const seq = ++placeSeq.current
    setLocating(false)
    setSpot({ point: null, faceId: null })
    setNoFix(false)
    go('pick', { method: 'map' })
    if (geoPermission() !== 'granted') return
    const p = await locate('park')
    // A tap got there first: leave the camera where the driver is looking.
    if (p && seq === placeSeq.current) setFix(p)
  }

  /** A searched address or cross streets: fly there and put the car on the nearest block, for the driver to confirm. */
  const searchPick = (p: LngLat) => {
    setNoFix(false)
    setFix(p)
    pickAt(p)
  }

  if (step === 'install') return <InstallGate onSkip={() => go('car')} onBack={() => setStep('welcome')} />
  if (step === 'reminders' && saved) return <ReminderAsk car={saved} onDone={afterReminders} />

  if (step === 'welcome')
    return (
      <div className="app first-run">
        <div className={`fr-page ${privacy ? '' : 'fr-welcome'}`}>
          {privacy ? (
            <div className="fr-privacy">
              <PrivacyNote onBack={() => setPrivacy(false)} backLabel="Back" />
            </div>
          ) : (
            <>
              <div className="fr-cover" aria-hidden="true">
                <img src={welcomeMap} alt="" />
              </div>
              <Logo size={56} />
              <div className="fr-head">
                <h1>Move your car less often</h1>
                <p>
                  Dodger plans the best route to find a parking spot. Once you’re parked, it reminds you when to move
                  and helps you find the next one.
                </p>
              </div>
              <ul className="fr-feats fr-feats-short">
                <li>
                  <span className="fr-ic">
                    <Route size={20} />
                  </span>
                  <span>One drive past the best blocks</span>
                </li>
                <li>
                  <span className="fr-ic">
                    <BellRing size={20} />
                  </span>
                  <span>Reminders before your block’s sweep</span>
                </li>
                <li>
                  <span className="fr-ic">
                    <Signpost size={20} />
                  </span>
                  <span>Built from the city’s parking signs</span>
                </li>
              </ul>
              <div className="fr-grow" />
              {accounts && (
                <p className="hint small fr-fine">Free for a day with no account. After that, sign in with a free account.</p>
              )}
              <p className="hint small fr-fine">
                Your GPS track stays on this phone.{' '}
                <button className="text-link" onClick={() => setPrivacy(true)}>
                  What Dodger stores
                </button>
              </p>
              <button className="primary big" onClick={() => go(needsGate() ? 'install' : 'car')}>
                Get started
              </button>
            </>
          )}
        </div>
      </div>
    )

  if (step === 'android')
    return (
      <div className="app first-run">
        <div className="fr-page">
          <Logo size={56} />
          <div className="fr-head">
            <h1>Put Dodger on your Home Screen</h1>
            <p>One tap to open it next time, and your reminders come from Dodger instead of Chrome.</p>
          </div>
          <div className="fr-grow" />
          <AndroidInstall surface="onboarding" onDone={() => finish()} />
          <button className="ghost small" onClick={() => finish('skipped')}>
            Not now
          </button>
        </div>
      </div>
    )

  return (
    <div className={`app first-run ${step === 'car' ? 'fr-car' : ''}`}>
      <MapView
        faces={faces}
        car={step === 'pick' ? spot.point : null}
        focus={fix}
        focusZoom={17}
        bottomInset={step === 'pick' ? 400 : 0}
        onFaceClick={step === 'pick' ? (id, p) => pickAt(p, id) : undefined}
        onMapClick={step === 'pick' ? (p) => pickAt(p) : undefined}
      />
      {step === 'car' ? (
        <div className="sheet fr-car-sheet">
          <div className="fr-head">
            <h1>Where’s your car?</h1>
            <p>Dodger reads that block’s signs and tells you when to move.</p>
          </div>
          <button className="fr-opt" onClick={useLocation}>
            <span className="fr-ic">
              <LocateFixed size={20} />
            </span>
            <span className="fr-opt-text">
              <b>Use my location</b>
            </span>
            <ChevronRight size={18} />
          </button>
          <button className="fr-opt" onClick={() => void pickOnMap()}>
            <span className="fr-ic">
              <MapIcon size={20} />
            </span>
            <span className="fr-opt-text">
              <b>Pick it on the map</b>
            </span>
            <ChevronRight size={18} />
          </button>
          <div className="fr-grow" />
          <p className="hint small">Dodger finds your block on this phone.</p>
          <button
            className="ghost small"
            onClick={() => {
              stepsDone.current++
              track('walkthrough_step_completed', {
                step_name: 'car',
                step_index: STEP_INDEX.car,
                method: 'not_parked',
              })
              afterReminders()
            }}
          >
            I’m not parked right now
          </button>
        </div>
      ) : (
        <div className="sheet">
          <ParkFlow
            face={face}
            point={spot.point}
            alongM={alongM}
            walk={undefined}
            locating={locating}
            loading={loading}
            sides={sides}
            onSide={(faceId) => setSpot((s) => ({ ...s, faceId }))}
            onMove={() => setSpot((s) => ({ ...s, moving: true }))}
            moving={!!spot.moving}
            onCancel={() => {
              if (spot.moving) return setSpot((s) => ({ ...s, moving: false }))
              // Back: a fix or streets still on their way change nothing (DODGER-209).
              placeSeq.current++
              setLocating(false)
              setLoading(false)
              setStep('car')
            }}
            pickTitle="Find your car’s block"
            pickExtra={
              <>
                {noFix && !locating && (
                  <Callout tone="warn" icon={LocateOff} title="Couldn’t find your location">
                    Search for where you parked, or tap the block on the map.
                  </Callout>
                )}
                {!online && (
                  <Callout tone="warn" icon={WifiOff} title="No connection">
                    The map needs one to load. Search for the cross streets where you parked, or try again once
                    you’re online.
                  </Callout>
                )}
                {!locating && <PlaceSearch placeholder="Address or cross streets" onPick={(pl) => searchPick(pl.at)} />}
              </>
            }
            onDone={() => {
              const car = useParking.getState().car
              stepsDone.current++
              track('walkthrough_step_completed', { step_name: 'pick', step_index: STEP_INDEX.pick })
              if (!car) return finish()
              setSaved(car)
              // The account, if needed, was asked for before the save (ParkFlow, accountGate.ts).
              toReminders(car)
            }}
          />
        </div>
      )}
    </div>
  )
}
