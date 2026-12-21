import { CircleCheck, Loader2, Mail } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { requestCode, setOnWall, submitCode, wallRelaxed } from './account.ts'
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
  onDone,
}: {
  car?: ParkedCar | null
  surface: 'after_save' | 'you'
  /** The wall (accountGate.ts): free-account copy, no Not now; signing in is the only way on. */
  required?: boolean
  onDone: (signedIn: boolean) => void
}) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The wall, after a failure on Dodger's side: Not now comes back, so nobody is stuck (account.ts, wallRelaxed).
  const [relaxed, setRelaxed] = useState(() => required && wallRelaxed())
  useEffect(() => {
    if (!required) return
    setOnWall(true)
    return () => setOnWall(false)
  }, [required])
  const fail = (err: string) => {
    setError(err)
    if (required && wallRelaxed()) setRelaxed(true)
  }
  const codeInput = useRef<HTMLInputElement>(null)
  useEffect(() => track(required ? 'account_wall_shown' : 'account_ask_shown', { surface }), [surface, required])
  // At the wall there's no button to leave, so leaving is the app going to the background. Counted once per showing.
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
      track('account_wall_left', { step: stepNow.current })
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [required])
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
    if (required) track('account_wall_signed_in', { step: 'code' })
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
                  Your first spot didn’t need one. To keep saving spots, sign in with your email. Your spot, moves and
                  settings come with you to any phone.
                </p>
              </>
            ) : (
              <>
                <h1 id="account-ask-title">Keep your spot on every phone</h1>
                <p>
                  Sign in with your email. Your spot, moves and settings are saved to your Dodger account and come back
                  if you clear Safari or switch phones.
                </p>
                <p>
                  <b>Your next saved spot needs a free account.</b>
                </p>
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
        {(!required || relaxed) && (
          <button
            type="button"
            className="ghost small"
            onClick={() => {
              track('account_ask_dismissed', { surface, step })
              onDone(false)
            }}
          >
            Not now
          </button>
        )}
        {step === 'email' && (
          <p className="hint small">
            {required ? 'This spot stays saved on this phone while you sign in.' : 'Sign photos stay on this phone unless you send them.'}
          </p>
        )}
      </form>
    </div>
  )
}
