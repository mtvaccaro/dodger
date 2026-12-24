import { Loader2, LogOut, Trash2, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '../store/session.ts'
import { deleteAccountHere, signOutHere } from './account.ts'
import { track } from './analytics.ts'
import { Button } from './Button.tsx'
import { Callout } from './Callout.tsx'
import { List, ListRow } from './List.tsx'
import { ScreenHeader } from './ScreenHeader.tsx'
import { toast } from './toast.ts'

/**
 * You → Account: who's signed in, Sign out and Delete account. Each asks first, saying what leaves this phone and
 * what stays; both end in a signed-out first run.
 */
export function AccountPanel({ onBack, onSignIn }: { onBack: () => void; onSignIn: () => void }) {
  const email = useSession((s) => s.session?.user.email)
  // Deleting needs the server to know who's asking; after the sign-in ends, Sign in again comes first.
  const expired = useSession((s) => s.status === 'expired')
  const [confirm, setConfirm] = useState<'out' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    const ok = confirm === 'out' ? await signOutHere() : await deleteAccountHere()
    setBusy(false)
    if (!ok) {
      return setError(
        confirm === 'out'
          ? 'Couldn’t save your latest changes. Check your connection and try again.'
          : 'Couldn’t delete your account. Check your connection and try again.',
      )
    }
    track(confirm === 'out' ? 'signed_out' : 'account_deleted')
    if (confirm === 'delete') toast({ content: 'Account deleted.' })
  }

  return (
    <>
      <ScreenHeader title="Account" onBack={onBack} />
      {expired ? (
        <>
          <p className="hint">Your sign-in as {email} ended. Sign in again to keep this phone in step with your account.</p>
          {confirm === null && (
            <Button variant="primary" size="lg" onClick={onSignIn}>
              Sign in again
            </Button>
          )}
        </>
      ) : (
        <p className="hint">Signed in as {email}</p>
      )}
      {confirm === null ? (
        <List>
          <ListRow title="Sign out" icon={LogOut} onClick={() => setConfirm('out')} />
          {!expired && (
            <ListRow title="Delete account" icon={Trash2} tone="danger" onClick={() => setConfirm('delete')} />
          )}
        </List>
      ) : (
        <div className="account-confirm" role="alertdialog" aria-labelledby="account-confirm-title">
          <h3 id="account-confirm-title">{confirm === 'out' ? 'Sign out of Dodger?' : 'Delete your account?'}</h3>
          <p>
            {confirm === 'out'
              ? 'Your spot, moves and settings leave this phone. They stay in your account for when you sign in again.'
              : 'This deletes your account, spot, moves and settings from Dodger’s server, and clears them and your photos from this phone. You can’t undo it.'}
          </p>
          {error && <Callout tone="alert" icon={WifiOff} title={error} />}
          <Button
            variant="primary"
            tone={confirm === 'out' ? 'default' : 'danger'}
            size="lg"
            disabled={busy}
            onClick={run}
          >
            {busy ? <Loader2 size={18} className="spin" aria-label="Working" /> : confirm === 'out' ? 'Sign out' : 'Delete account'}
          </Button>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => {
              setConfirm(null)
              setError(null)
            }}
          >
            {confirm === 'out' ? 'Stay signed in' : 'Keep my account'}
          </Button>
        </div>
      )}
    </>
  )
}
