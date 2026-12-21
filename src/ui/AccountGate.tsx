import { AccountAsk } from './AccountAsk.tsx'
import { softAskDismissed, useAccountGate } from './account.ts'

/**
 * The account ask or wall, over everything, while requireAccount (account.ts) waits on it: before a route, a drive or
 * a saved spot. Signed in or Not now goes on with what was tapped; Back at the wall drops it.
 */
export function AccountGate() {
  const open = useAccountGate((s) => s.open)
  if (!open) return null
  return (
    <AccountAsk
      key={`${open.step}-${open.trigger}`}
      surface="gate"
      trigger={open.trigger}
      required={open.step === 'wall'}
      betaNotice={open.step === 'soft'}
      onBack={() => open.done(false)}
      onDone={(signedIn) => {
        if (!signedIn) softAskDismissed()
        open.done(true)
      }}
    />
  )
}
