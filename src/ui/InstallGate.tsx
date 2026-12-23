import { Copy, Download, Ellipsis, Menu, Share, SquarePlus } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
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

/** The three taps to put Dodger on an iPhone's Home Screen, in the browser you're using. */
export function IosInstallSteps() {
  const steps = [firstStep(), ADD, OPEN_FROM_HOME]
  return (
    <>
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
  useEffect(() => track('install_prompt_shown', { surface: inAppBrowser ? 'in_app_browser' : 'ios_gate' }), [])

  const skip = () => {
    skipInstall()
    track('install_prompt_dismissed', { surface: 'ios_gate' })
    onSkip()
  }

  return (
    <div className="app install-gate">
      <div className="install-card">
        {onBack && (
          <button className="ghost small install-back" onClick={onBack}>
            Back
          </button>
        )}
        {inAppBrowser || iosNeedsSafari ? (
          <>
            <h1>Open Dodger in {isIOS ? 'Safari' : 'Chrome'}</h1>
            {iosNeedsSafari ? (
              <p>On this iOS version, only Safari can add Dodger to your Home Screen.</p>
            ) : (
              <p>
                This browser can’t add Dodger to your Home Screen. Tap{' '}
                <Ellipsis size={16} className="inline-icon" /> or the share menu and choose{' '}
                <b>Open in {isIOS ? 'Safari' : 'Chrome'}</b> (or Open in browser).
              </p>
            )}
            <button
              className="primary big"
              onClick={async () => {
                await navigator.clipboard?.writeText(location.href).catch(() => {})
                setCopied(true)
              }}
            >
              <Copy size={18} /> {copied ? 'Link copied' : 'Copy the link'}
            </button>
            {copied && (
              <p className="hint">
                Open {isIOS ? 'Safari' : 'Chrome'}, tap the address bar and paste the link.
              </p>
            )}
          </>
        ) : (
          <>
            <h1>Put Dodger on your Home Screen</h1>
            <p>iPhone only sends reminders to Home Screen apps.</p>
            <IosInstallSteps />
            <p className="hint">Do it first. Setup in {browserName} doesn’t carry over.</p>
          </>
        )}
        <button className="ghost small" onClick={skip}>
          Continue in browser
        </button>
        <p className="hint small">
          No reminders in the browser. Your calendar can remind you instead.
        </p>
      </div>
    </div>
  )
}

export function AndroidInstall({ surface, onDone }: { surface: string; onDone?: () => void }) {
  useEffect(() => track('install_prompt_shown', { surface }), [surface])
  return (
    <button
      className="primary"
      onClick={async () => {
        const ok = await promptInstall()
        if (ok) trackOnce('install_added_to_home_screen', 'device', { method: 'prompt', surface })
        else track('install_prompt_dismissed', { surface })
        onDone?.()
      }}
    >
      <Download size={18} /> Install Dodger
    </button>
  )
}
