import { useParking } from '../store/parking.ts'
import { CircleCheck, Loader2, Mail } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { requestCode, setOnWall, submitCode, wallRelaxed } from './account.ts'
import type { GateTrigger } from './accountGate.ts'
import { CodeBoxes } from './CodeBoxes.tsx'
import { track } from './analytics.ts'
import { Callout } from './Callout.tsx'
import { fmtWhen } from './format.ts'
import { toast } from './toast.ts'

/**
 * Sign in with an emailed code, full screen. After Save spot (with `car`) it's the account ask; from the You tab it's
 * plain sign-in. Two steps: the email, then the 6-digit code. Not now leaves everything on this phone as it was.
 */
export function AccountAsk({
  car,
  surface,
  required = false,
  trigger,
  betaNotice = false,
  onBack,
  onDone,
}: {
  car?: ParkedCar | null
  surface: 'after_save' | 'you' | 'gate' | 'install'
  /** The wall (accountGate.ts): free-account copy, no Not now; Back cancels what was tapped. */
  required?: boolean
  /** What was tapped when the account was asked for (Find a spot, a drive, Save spot). */
  trigger?: GateTrigger
  /** The beta phone's one ask (AccountGate): says the free account is coming. Nowhere else. */
  betaNotice?: boolean
  onBack?: () => void
  onDone: (signedIn: boolean) => void
}) {
  const parked = useParking((p) => !!p.car)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The wall, after a failure on Dodger's side: Not now comes back, so nobody is stuck (account.ts, wallRelaxed).
  const [relaxed, setRelaxed] = useState(() => required && wallRelaxed())
  useEffect(() => {
    if (!required) return
    setOnWall(trigger ?? 'save')
    return () => setOnWall(null)
  }, [required, trigger])
  const fail = (err: string) => {
    setError(err)
    if (required && wallRelaxed()) setRelaxed(true)
  }
  const codeInput = useRef<HTMLInputElement>(null)
  useEffect(
    () => track(required ? 'account_wall_shown' : 'account_ask_shown', { surface, trigger: trigger ?? null }),
    [surface, required, trigger],
  )
  // Leaving the wall: Back (below), or the app going to the background, counted once per showing.
  const stepNow = useRef(step)
  useEffect(() => {
    stepNow.current = step
  }, [step])
  useEffect(() => {
    if (!required) return
    let left = false
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || left) return
      left = true
      track('account_wall_left', { trigger: trigger ?? null, step: stepNow.current, reason: 'background' })
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [required, trigger])
  useEffect(() => {
    if (step === 'code') codeInput.current?.focus()
  }, [step])

  const send = async (again = false) => {
    setBusy(true)
    setError(null)
    const err = await requestCode(email)
    setBusy(false)
    if (err) return fail(err)
    track('account_code_sent', { surface, again })
    if (again) toast({ content: `New code sent to ${email.trim()}.` })
    setCode('')
    setStep('code')
  }
  const signIn = async (c = code) => {
    setBusy(true)
    setError(null)
    const err = await submitCode(email, c)
    setBusy(false)
    if (err) return fail(err)
    track('signed_in', { surface })
    if (required) track('account_wall_signed_in', { trigger: trigger ?? null })
    toast({ content: `Signed in as ${email.trim().toLowerCase()}.` })
    onDone(true)
  }

  return (
    <div className="app install-gate reminder-ask" role="dialog" aria-modal="true" aria-labelledby="account-ask-title">
      <form
        className="install-card"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void (step === 'email' ? send() : signIn())
        }}
      >
        {car?.deadline && (
          <p className="ask-saved">
            <CircleCheck size={18} aria-hidden /> Spot saved. Move by {fmtWhen(car.deadline)}.
          </p>
        )}
        <span className="ask-icon" aria-hidden>
          <Mail size={22} strokeWidth={2.2} />
        </span>
        {step === 'email' ? (
          <>
            {required ? (
              <>
                <h1 id="account-ask-title">Create your free account to keep using Dodger</h1>
                <p>
                  Your free day is up. To keep finding spots, driving routes and saving where you parked, sign in with
                  your email. Your spot, moves and settings come with you to any phone.
                </p>
              </>
            ) : (
              <>
                <h1 id="account-ask-title">Keep your spot on every phone</h1>
                <p>
                  Sign in with your email. Your spot, moves and settings are saved to your Dodger account and come back
                  if you clear this browser or switch phones.
                </p>
                {betaNotice && (
                  <p>
                    <b>
                      In 24 hours, you’ll need a free account to find spots, drive routes and save where you parked.
                    </b>
                  </p>
                )}
              </>
            )}
            <label className="field">
              Email
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <h1 id="account-ask-title">Enter the code from your email</h1>
            <p>
              We sent a 6-digit code to <b>{email.trim()}</b>. It works for 10 minutes.
            </p>
            <CodeBoxes
              inputRef={codeInput}
              value={code}
              onChange={(c) => {
                setCode(c)
                if (error) setError(null)
              }}
              onComplete={(c) => {
                if (!busy) void signIn(c)
              }}
              invalid={!!error}
              describedBy={error ? 'account-error' : undefined}
            />
          </>
        )}
        {error && (
          <div id="account-error">
            <Callout tone="alert" icon={Mail} title={error} />
          </div>
        )}
        <button type="submit" className="primary big" disabled={busy}>
          {busy ? <Loader2 size={18} className="spin" aria-label="Working" /> : step === 'email' ? 'Email me a code' : 'Sign in'}
        </button>
        {step === 'code' && (
          <>
            <button type="button" className="ghost small" disabled={busy} onClick={() => void send(true)}>
              Send a new code
            </button>
            <button
              type="button"
              className="ghost small"
              onClick={() => {
                setStep('email')
                setError(null)
              }}
            >
              Use a different email
            </button>
          </>
        )}
        {required && !relaxed && onBack && (
          <button
            type="button"
            className="ghost small"
            onClick={() => {
              track('account_wall_left', { trigger: trigger ?? null, step, reason: 'back' })
              onBack()
            }}
          >
            Back
          </button>
        )}
        {(!required || relaxed) && (
          <button
            type="button"
            className="ghost small"
            onClick={() => {
              track('account_ask_dismissed', { surface, step, trigger: trigger ?? null })
              onDone(false)
            }}
          >
            Not now
          </button>
        )}
        {step === 'email' && (
          <p className="hint small">
            {required
              ? parked
                ? 'Your parked spot, its reminders, Stats and You work without an account.'
                : 'The map and each block’s rules work without an account.'
              : 'No password. Dodger emails you a code each time you sign in.'}
          </p>
        )}
      </form>
    </div>
  )
}
