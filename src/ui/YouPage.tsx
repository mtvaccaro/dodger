import { useEffect, useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { AlertsPanel } from './AlertsPanel.tsx'
import { PrivacyNote } from './PrivacyNote.tsx'
import { SettingsPanel } from './SettingsPanel.tsx'

export type YouScreen = 'main' | 'alerts' | 'privacy'

// Dev only: `?panel=privacy` opens the privacy note the first time You shows, not every time.
let devStart: YouScreen =
  import.meta.env.DEV && new URLSearchParams(location.search).get('panel') === 'privacy' ? 'privacy' : 'main'

/** The You tab: settings today, and the account once there is one. Reminders and Privacy open inside it. */
export function YouPage({ car }: { car: ParkedCar | null }) {
  const [screen, setScreen] = useState<YouScreen>(devStart)
  useEffect(() => {
    devStart = 'main'
  }, [])
  return (
    <main className="tab-page" key={screen}>
      {screen === 'alerts' ? (
        <AlertsPanel car={car} onBack={() => setScreen('main')} backLabel="Back" />
      ) : screen === 'privacy' ? (
        <PrivacyNote onBack={() => setScreen('main')} backLabel="Back" />
      ) : (
        <SettingsPanel
          onReminders={() => setScreen('alerts')}
          onHome={() => usePrefs.getState().set({ onboarded: false })}
          onPrivacy={() => setScreen('privacy')}
        />
      )}
    </main>
  )
}
