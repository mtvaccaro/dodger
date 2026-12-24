import { CloudUpload, Compass, Copy, Download, Ellipsis, Menu, Share, SquarePlus } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParking } from '../store/parking.ts'
import { useSession } from '../store/session.ts'
import { AccountAsk } from './AccountAsk.tsx'
import { accountsAvailable } from './account.ts'
import { AskScreen } from './Ask.tsx'
import { Button } from './Button.tsx'
import { Callout } from './Callout.tsx'
import { track, trackOnce } from './analytics.ts'
import { Logo } from './Logo.tsx'
import { browser, browserName, inAppBrowser, iosNeedsSafari, isIOS, promptInstall, skipInstall } from './platform.ts'

type Step = { icon: ReactNode; text: ReactNode }

const OPEN_FROM_HOME: Step = {
  icon: (
    <span className="install-icon app">
      <Logo />
    </span>
  ),
  text: (
    <>
      Open <b>Dodger</b> from your Home Screen and set up there.
    </>
  ),
}
const ADD: Step = {
  icon: (
    <span className="install-icon">
      <SquarePlus size={22} />
    </span>
  ),
  text: (
    <>
      Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.
    </>
  ),
}
const icon = (Icon: typeof Share) => (
  <span className="install-icon">
    <Icon size={22} />
  </span>
)

/** The first tap differs by browser; the rest is the same everywhere on iPhone. */
function firstStep(): Step {
  switch (browser) {
    case 'safari':
      return {
        icon: icon(Share),
        text: (
          <>
            Tap <b>Share</b> in Safari’s toolbar. On iOS 26, tap <Ellipsis size={16} className="inline-icon" /> first.
          </>
        ),
      }
    case 'chrome':
      return {
        icon: icon(Share),
        text: (
          <>
            Tap <b>Share</b> <Share size={15} className="inline-icon" /> in Chrome’s address bar.
          </>
        ),
      }
    case 'edge':
      return {
        icon: icon(Ellipsis),
        text: (
          <>
            Tap <Ellipsis size={16} className="inline-icon" /> at the bottom of Edge, then <b>Share</b>.
          </>
        ),
      }
    case 'firefox':
      return {
        icon: icon(Menu),
        text: (
          <>
            Tap <Menu size={16} className="inline-icon" /> in Firefox, then <b>Share</b>.
          </>
        ),
      }
    default:
      return {
        icon: icon(Share),
        text: (
          <>
            Open {browserName}’s <b>Share</b> menu.
          </>
        ),
      }
  }
}

/**
 * A Home Screen app starts with empty storage on iPhone, so a spot or moves saved in the browser stay behind unless an
 * account carries them (DODGER-219). Signed out with something saved, say so and offer sign-in before the steps; signed
 * in, say to sign in again in the Home Screen app. Nothing saved, or no accounts on this server: nothing.
 */
function useCarryOver(): boolean {
  const saved = useParking((p) => !!p.car || p.history.length > 0)
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let live = true
    void accountsAvailable().then((a) => live && setAvailable(a))
    return () => {
      live = false
    }
  }, [])
  return saved && available
}

function CarryOver() {
  const shown = useCarryOver()
  const session = useSession((s) => s.session)
  const signedIn = useSession((s) => s.status === 'signed-in')
  const [asking, setAsking] = useState(false)
  if (!shown) return null
  if (signedIn)
    return (
      <p className="hint carry-over">
        In the Home Screen app, sign in
        {session?.user.email ? (
          <>
            {' '}
            as <b>{session.user.email}</b>
          </>
        ) : null}{' '}
        and your spot comes along.
      </p>
    )
  return (
    <div className="carry-over">
      <Callout
        tone="warn"
        icon={CloudUpload}
        title={`Your spot stays in ${browserName}`}
        action={<Button onClick={() => setAsking(true)}>Sign in first</Button>}
      >
        The Home Screen app starts empty. Sign in first and your spot and moves come along.
      </Callout>
      {asking && createPortal(<AccountAsk surface="install" onDone={() => setAsking(false)} />, document.body)}
    </div>
  )
}

/** The three taps to put Dodger on an iPhone's Home Screen, in the browser you're using. */
export function IosInstallSteps() {
  const steps = [firstStep(), ADD, OPEN_FROM_HOME]
  return (
    <>
      <CarryOver />
      <ol className="install-steps">
        {steps.map((st, i) => (
          <li key={i}>
            {st.icon}
            <span>{st.text}</span>
          </li>
        ))}
      </ol>
      {browser !== 'safari' && (
        <p className="hint">Don’t see Add to Home Screen? Open this page in Safari and do it there.</p>
      )}
    </>
  )
}

/**
 * First onboarding step on iPhone in the browser. A Home Screen web app keeps its own storage, apart from Safari, so
 * setting up here first would be lost on install; and iPhone only delivers push to Home Screen web apps.
 */
export function InstallGate({ onSkip, onBack }: { onSkip: () => void; onBack?: () => void }) {
  const [copied, setCopied] = useState(false)
  // With a spot saved, the steps already say what comes along; "doesn't carry over" would contradict them.
  const carryOver = useCarryOver()
  useEffect(() => track('install_prompt_shown', { surface: inAppBrowser ? 'in_app_browser' : 'ios_gate' }), [])

  const skip = () => {
    skipInstall()
    track('install_prompt_dismissed', { surface: 'ios_gate' })
    onSkip()
  }

  const blocked = inAppBrowser || iosNeedsSafari
  return (
    <AskScreen
      icon={blocked ? Compass : SquarePlus}
      title={blocked ? `Open Dodger in ${isIOS ? 'Safari' : 'Chrome'}` : 'Put Dodger on your Home Screen'}
      titleId="install-title"
      onBack={onBack}
      actions={
        <>
          {blocked && (
            <Button
              variant="primary"
              size="lg"
              onClick={async () => {
                await navigator.clipboard?.writeText(location.href).catch(() => {})
                setCopied(true)
              }}
            >
              <Copy size={18} /> {copied ? 'Link copied' : 'Copy the link'}
            </Button>
          )}
          <Button variant="quiet" onClick={skip}>
            Continue in browser
          </Button>
        </>
      }
      foot="No reminders in the browser. Your calendar can remind you instead."
    >
      {blocked ? (
        <>
          {iosNeedsSafari ? (
            <p>On this iOS version, only Safari can add Dodger to your Home Screen.</p>
          ) : (
            <p>
              This browser can’t add Dodger to your Home Screen. Tap <Ellipsis size={16} className="inline-icon" /> or
              the share menu and choose <b>Open in {isIOS ? 'Safari' : 'Chrome'}</b> (or Open in browser).
            </p>
          )}
          {copied && (
            <p className="hint">Open {isIOS ? 'Safari' : 'Chrome'}, tap the address bar and paste the link.</p>
          )}
        </>
      ) : (
        <>
          <p>iPhone only sends reminders to Home Screen apps.</p>
          <IosInstallSteps />
          {!carryOver && <p className="hint">Do it first. Setup in {browserName} doesn’t carry over.</p>}
        </>
      )}
    </AskScreen>
  )
}

export function AndroidInstall({ surface, onDone }: { surface: string; onDone?: () => void }) {
  useEffect(() => track('install_prompt_shown', { surface }), [surface])
  return (
    <Button
      variant="primary"
      onClick={async () => {
        const ok = await promptInstall()
        if (ok) trackOnce('install_added_to_home_screen', 'device', { method: 'prompt', surface })
        else track('install_prompt_dismissed', { surface })
        onDone?.()
      }}
    >
      <Download size={18} /> Install Dodger
    </Button>
  )
}
