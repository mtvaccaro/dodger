import { Copy, Download, Ellipsis, Share, SquarePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { track } from './analytics.ts'
import { Logo } from './Logo.tsx'
import { inAppBrowser, isIOS, promptInstall, skipInstall } from './platform.ts'


/** The three taps to put Dodger on an iPhone's Home Screen, drawn as Safari shows them. */
export function IosInstallSteps() {
  return (
    <ol className="install-steps">
      <li>
        <span className="install-icon">
          <Share size={22} />
        </span>
        <span>
          Tap <b>Share</b> in Safari's toolbar. On iOS 26, tap <Ellipsis size={16} className="inline-icon" /> first.
        </span>
      </li>
      <li>
        <span className="install-icon">
          <SquarePlus size={22} />
        </span>
        <span>
          Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.
        </span>
      </li>
      <li>
        <span className="install-icon app">
          <Logo />
        </span>
        <span>
          Open <b>Dodger</b> from your Home Screen and set up there.
        </span>
      </li>
    </ol>
  )
}

/**
 * First onboarding step on iPhone in the browser. A Home Screen web app keeps its own storage, apart from Safari, so
 * setting up here first would be lost on install; and iPhone only delivers push to Home Screen web apps.
 */
export function InstallGate({ onSkip }: { onSkip: () => void }) {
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
        {inAppBrowser ? (
          <>
            <h1>Open Dodger in {isIOS ? 'Safari' : 'Chrome'}</h1>
            <p>
              This browser is inside another app, so it can't add Dodger to your Home Screen or send reminders. Tap{' '}
              <Ellipsis size={16} className="inline-icon" /> or the share menu and choose <b>Open in {isIOS ? 'Safari' : 'Chrome'}</b>{' '}
              (or Open in browser).
            </p>
            <button
              className="primary big"
              onClick={async () => {
                await navigator.clipboard?.writeText(location.href).catch(() => {})
                setCopied(true)
              }}
            >
              <Copy size={18} /> {copied ? `Link copied. Paste it in ${isIOS ? 'Safari' : 'Chrome'}` : 'Copy the link'}
            </button>
          </>
        ) : (
          <>
            <h1>Put Dodger on your Home Screen</h1>
            <p>So we can remind you to move your car. iPhone only sends reminders to apps on the Home Screen.</p>
            <IosInstallSteps />
            <p className="hint">Do this first: anything you set up here in Safari won't carry over.</p>
          </>
        )}
        <button className="ghost small" onClick={skip}>
          Continue in browser
        </button>
        <p className="hint small">In the browser, reminders can't reach you. You can add them to your calendar instead.</p>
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
        track(ok ? 'install_accepted' : 'install_prompt_dismissed', { surface })
        onDone?.()
      }}
    >
      <Download size={18} /> Install Dodger
    </button>
  )
}
