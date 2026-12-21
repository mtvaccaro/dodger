import { useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { usePrefs } from '../store/prefs.ts'
import { AlertsPanel } from './AlertsPanel.tsx'
import { PrivacyNote } from './PrivacyNote.tsx'
import { SettingsPanel } from './SettingsPanel.tsx'

export type YouScreen = 'main' | 'alerts' | 'privacy'

/** The You tab: settings today, and the account once there is one. Reminders and Privacy open inside it. */
export function YouPage({ car, initial = 'main' }: { car: ParkedCar | null; initial?: YouScreen }) {
  const [screen, setScreen] = useState<YouScreen>(initial)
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
