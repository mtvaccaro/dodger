import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from './Button.tsx'
import { createPortal } from 'react-dom'
import { photoFor, useParking } from '../store/parking.ts'

/** The sign photo saved with this spot, full screen. It stays on this phone. */
export function SignPhoto({ carId, onClose }: { carId: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    let made: string | null = null
    photoFor(carId).then((blob) => {
      if (!blob) {
        // Gone from this phone (storage cleared): stop offering it.
        useParking.getState().updateCar({ hasPhoto: false })
        return setMissing(true)
      }
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => {
      if (made) URL.revokeObjectURL(made)
    }
  }, [carId])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // On the page itself, over the tab bar and wordmark, not inside the card.
  return createPortal(
    <div className="ask-backdrop sign-photo" role="dialog" aria-modal="true" aria-label="Sign photo" onClick={onClose}>
      <Button variant="icon" className="sign-photo-close" aria-label="Close" onClick={onClose}>
        <X size={24} />
      </Button>
      {url && <img src={url} alt="The parking sign where you parked" onClick={(e) => e.stopPropagation()} />}
      {missing && <p className="hint">This photo isn’t on this phone anymore.</p>}
    </div>,
    document.body,
  )
}
