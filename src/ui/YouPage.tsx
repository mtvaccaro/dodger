import { useEffect, useState } from 'react'
import type { ParkedCar } from '../store/parking.ts'
import { useSession } from '../store/session.ts'
import { accountsAvailable } from './account.ts'
import { AccountAsk } from './AccountAsk.tsx'
import { AccountPanel } from './AccountPanel.tsx'
import { usePrefs } from '../store/prefs.ts'
import { AlertsPanel } from './AlertsPanel.tsx'
import { PrivacyNote } from './PrivacyNote.tsx'
import { SettingsPanel } from './SettingsPanel.tsx'
import type { Dataset } from '../engine/types.ts'
import type { WalkInfo } from '../engine/zones.ts'
import type { FindRequest } from './FindSpot.tsx'
import { TripPanel } from './TripPanel.tsx'

export type YouScreen = 'main' | 'alerts' | 'privacy' | 'account' | 'signin' | 'trip'

// Dev only: `?panel=privacy` opens the privacy note the first time You shows, not every time;
// `?panel=account` (with `?auth=signed-in`) and `?panel=signin` open those.
const devPanel = import.meta.env.DEV ? new URLSearchParams(location.search).get('panel') : null
let devStart: YouScreen = devPanel === 'privacy' || devPanel === 'account' || devPanel === 'signin' ? devPanel : 'main'

/** The You tab: the account, settings, and Reminders, Going away, Privacy and Account opening inside it. */
export function YouPage({
  car,
  ds,
  walk,
  onTripFind,
}: {
  car: ParkedCar | null
  ds: Dataset | null
  walk: Map<string, WalkInfo> | null
  /** Find a spot for the trip: Home takes it from here. */
  onTripFind: (req: FindRequest) => void
}) {
  const [screen, setScreen] = useState<YouScreen>(devStart)
  const [accounts, setAccounts] = useState(false)
  const status = useSession((s) => s.status)
  useEffect(() => {
    devStart = 'main'
    void accountsAvailable().then(setAccounts)
  }, [])
  if (screen === 'signin') return <AccountAsk surface="you" onDone={() => setScreen('main')} />
  return (
    <main className="tab-page" key={screen + status}>
      {screen === 'trip' ? (
        <TripPanel car={car} ds={ds} walk={walk} from="you" onBack={() => setScreen('main')} onFind={onTripFind} />
      ) : screen === 'alerts' ? (
        <AlertsPanel car={car} onBack={() => setScreen('main')} from="you" />
      ) : screen === 'account' && status !== 'signed-out' ? (
        <AccountPanel onBack={() => setScreen('main')} onSignIn={() => setScreen('signin')} />
      ) : screen === 'privacy' ? (
        <PrivacyNote onBack={() => setScreen('main')} />
      ) : (
        <SettingsPanel
          onReminders={() => setScreen('alerts')}
          onTrip={() => setScreen('trip')}
          onHome={() => usePrefs.getState().set({ onboarded: false })}
          onPrivacy={() => setScreen('privacy')}
          onAccount={() => setScreen('account')}
          onSignIn={() => setScreen('signin')}
          accounts={accounts}
        />
      )}
    </main>
  )
}
