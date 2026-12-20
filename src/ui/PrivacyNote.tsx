import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { deviceId } from './device.ts'
import { PRIVACY_EMAIL, PRIVACY_LEAD, PRIVACY_SECTIONS, PRIVACY_UPDATED } from './privacyText.ts'

/** What Dodger stores, where, and when it's deleted (text in privacyText.ts). From Settings and onboarding. */
export function PrivacyNote({ onBack, backLabel = 'Done' }: { onBack: () => void; backLabel?: string }) {
  const id = deviceId()
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard
      ?.writeText(id)
      .then(() => setCopied(true))
      .catch(() => {})
  }
  return (
    <>
      <div className="step-title">
        <h2>Privacy</h2>
        <button className="ghost small" onClick={onBack}>
          {backLabel}
        </button>
      </div>
      <div className="privacy-note">
        <p className="privacy-lead">{PRIVACY_LEAD}</p>
        {PRIVACY_SECTIONS.map((s) => (
          <section key={s.title}>
            <h3>{s.title}</h3>
            {s.body.map((p) => (
              <p key={p}>{p.includes(PRIVACY_EMAIL) ? withEmail(p) : p}</p>
            ))}
          </section>
        ))}
        <div className="privacy-id mp-mask">
          <span>
            <small>Your device id</small>
            <code>{id}</code>
          </span>
          <button className="ghost small" onClick={copy} aria-label="Copy device id">
            {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p className="privacy-updated">Updated {PRIVACY_UPDATED}</p>
      </div>
    </>
  )
}

function withEmail(p: string) {
  const [before, after] = p.split(PRIVACY_EMAIL)
  return (
    <>
      {before}
      <a href={`mailto:${PRIVACY_EMAIL}?subject=${encodeURIComponent('Delete my Dodger data')}&body=${encodeURIComponent(`Device id: ${deviceId()}`)}`}>
        {PRIVACY_EMAIL}
      </a>
      {after}
    </>
  )
}
