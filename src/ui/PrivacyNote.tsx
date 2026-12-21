import { Check, ChevronDown, Copy, Server, Share2, Smartphone, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { usePrefs } from '../store/prefs.ts'
import { track } from './analytics.ts'
import { deviceId } from './device.ts'
import {
  PRIVACY_CARDS,
  PRIVACY_EMAIL,
  PRIVACY_HEADLINE,
  PRIVACY_ID_HELP,
  PRIVACY_ID_TITLE,
  PRIVACY_LEAD,
  PRIVACY_UPDATED,
  type PrivacyCard,
} from './privacyText.ts'

const ICONS: Record<PrivacyCard['id'], LucideIcon> = { phone: Smartphone, server: Server, shared: Share2 }

/**
 * Where Dodger keeps your data today (text in privacyText.ts): three cards that open one at a time for the details,
 * the switch for sending sign photos, then the device ID for deletion requests. From Settings and the home step of onboarding.
 */
export function PrivacyNote({ onBack, backLabel = 'Done' }: { onBack: () => void; backLabel?: string }) {
  const [open, setOpen] = useState<PrivacyCard['id'] | null>(null)
  return (
    <>
      <div className="step-title">
        <h2>{PRIVACY_HEADLINE}</h2>
        <button className="ghost small" onClick={onBack}>
          {backLabel}
        </button>
      </div>
      <p className="hint">{PRIVACY_LEAD}</p>
      <div className="privacy-cards">
        {PRIVACY_CARDS.map((c) => (
          <Card key={c.id} card={c} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} />
        ))}
      </div>
      <SignPhotoSwitch />
      <DeviceIdCard />
      <p className="privacy-updated">Updated {PRIVACY_UPDATED}</p>
    </>
  )
}

function Card({ card, open, onToggle }: { card: PrivacyCard; open: boolean; onToggle: () => void }) {
  const Icon = ICONS[card.id]
  const panel = `privacy-${card.id}`
  return (
    <div className={open ? 'privacy-card open' : 'privacy-card'}>
      <button className="privacy-card-head" aria-expanded={open} aria-controls={panel} onClick={onToggle}>
        <span className="privacy-icon" aria-hidden>
          <Icon size={20} strokeWidth={2} />
        </span>
        <span className="privacy-card-text">
          <b>{card.title}</b>
          <small>{card.summary}</small>
        </span>
        <ChevronDown size={18} className="privacy-chevron" aria-hidden />
      </button>
      {open && (
        <ul className="privacy-details" id={panel}>
          {card.details.map((d) => (
            <li key={d.text}>
              {d.name && <b>{d.name}</b>}
              <span>{d.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The same choice as on Save spot: send the sign photo to Dodger, or keep it on this phone. */
function SignPhotoSwitch() {
  const on = usePrefs((s) => s.signPhotoShare)
  return (
    <div className="toggle-group">
      <label className="toggle">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            usePrefs.getState().set({ signPhotoShare: e.target.checked })
            track('sign_photo_share_changed', { on: e.target.checked, surface: 'privacy' })
          }}
        />
        <span className="toggle-text">
          <b>Send sign photos to Dodger</b>
          <small>{on ? 'From Save spot, to check our sign data' : 'Photos stay on this phone'}</small>
        </span>
      </label>
    </div>
  )
}

function DeviceIdCard() {
  const id = deviceId()
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard
      ?.writeText(id)
      .then(() => setCopied(true))
      .catch(() => {})
  }
  const [before, after] = PRIVACY_ID_HELP.split(PRIVACY_EMAIL)
  const mail = `mailto:${PRIVACY_EMAIL}?subject=${encodeURIComponent('Delete my Dodger data')}&body=${encodeURIComponent(`Device ID: ${id}`)}`
  return (
    <div className="privacy-id">
      <div className="privacy-id-row">
        <span className="privacy-id-text">
          <b>{PRIVACY_ID_TITLE}</b>
          <code className="mp-mask">{id}</code>
        </span>
        <button className="ghost small" onClick={copy} aria-label={copied ? 'Device ID copied' : 'Copy device ID'}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p>
        {before}
        <a href={mail}>{PRIVACY_EMAIL}</a>
        {after}
      </p>
    </div>
  )
}
