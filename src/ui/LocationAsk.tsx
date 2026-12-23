import { MapPin, MapPinOff } from 'lucide-react'
import { useParking } from '../store/parking.ts'
import { answerLocationAsk, useLocationAsk } from './location.ts'
import { browser, browserName, isAndroid, isIOS, isStandalone } from './platform.ts'

const COPY = {
  park: {
    title: 'Find the block you’re on',
    body: 'Finds your car’s block and its sweep times.',
  },
  route: {
    title: 'Show where you are on the route',
    body: 'Moves the guide along as you drive.',
  },
  start: {
    title: 'Start the route where you are',
    body: 'Dodger plans the drive from here. Without it, the route starts at home.',
  },
  follow: {
    title: 'Follow along as you drive',
    body: 'Keeps the 3D view on the street you’re driving.',
  },
} as const

function TurnBackOn() {
  // A Home Screen web app, and Safari itself, use Safari's location setting; other iPhone browsers have their own.
  if (isIOS && !isStandalone() && browser !== 'safari' && browserName !== 'your browser')
    return (
      <p className="hint">
        Open <b>Settings</b> → <b>Apps</b> → <b>{browserName}</b> → <b>Location</b>, choose <b>While Using the App</b>,
        then come back and tap Try again.
      </p>
    )
  if (isIOS)
    return (
      <p className="hint">
        Open <b>Settings</b> → <b>Privacy &amp; Security</b> → <b>Location Services</b>, set <b>Safari Websites</b> to{' '}
        <b>While Using the App</b>, then come back and tap Try again.
      </p>
    )
  if (isAndroid)
    return (
      <p className="hint">
        {isStandalone() ? (
          <>
            Press and hold the Dodger icon → <b>App info</b> → <b>Permissions</b> → <b>Location</b> → <b>Allow</b>.
          </>
        ) : (
          <>
            Tap the icon left of the address bar → <b>Permissions</b> → <b>Location</b> → <b>Allow</b>.
          </>
        )}
      </p>
    )
  return <p className="hint">Allow location for this site in your browser’s site settings, then tap Try again.</p>
}

/**
 * The in-product moment before the system location prompt: what it's for and what happens without it. Shown by
 * `locate()` only when someone has just tapped something that needs their position.
 */
export function LocationAsk() {
  const ask = useLocationAsk()
  const parked = useParking((s) => !!s.car)
  if (!ask) return null
  const copy = COPY[ask.reason]
  const skip =
    ask.reason === 'start'
      ? 'Start from home'
      : ask.reason === 'route'
      ? parked
        ? 'Start from my parked car'
        : 'Start from home'
      : ask.reason === 'follow'
        ? 'Not now'
        : 'I’ll pick it on the map'
  const Icon = ask.denied ? MapPinOff : MapPin
  return (
    <div className="ask-backdrop" role="dialog" aria-modal="true" aria-labelledby="location-ask-title">
      <div className="ask-card">
        <span className={`ask-icon${ask.denied ? ' off' : ''}`} aria-hidden>
          <Icon size={22} strokeWidth={2.2} />
        </span>
        <h2 id="location-ask-title">{ask.denied ? 'Location is off for Dodger' : copy.title}</h2>
        {ask.denied ? <TurnBackOn /> : <p>{copy.body}</p>}
        {!ask.denied && <p className="hint">Used only while Dodger is open. Not stored on our servers.</p>}
        <button className="primary big" onClick={() => answerLocationAsk(true)}>
          {ask.denied ? 'Try again' : 'Use my location'}
        </button>
        <button className="ghost small" onClick={() => answerLocationAsk(false)}>
          {skip}
        </button>
      </div>
    </div>
  )
}
