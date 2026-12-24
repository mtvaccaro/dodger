import { create } from 'zustand'

export type Tab = 'home' | 'stats' | 'you'

// Dev only: `?panel=settings|privacy|account|signin` opens on the You tab.
const devPanel = import.meta.env.DEV ? new URLSearchParams(location.search).get('panel') : null

/**
 * The open tab, kept outside Home so it survives Home making way for a full-screen step (You → Home and walking
 * distance, say) and coming back. `youKey` changes when You is tapped again, to take the You page back to its list.
 */
export const useTabs = create<{ tab: Tab; youKey: number }>(() => ({
  tab: devPanel && ['settings', 'privacy', 'account', 'signin'].includes(devPanel) ? 'you' : 'home',
  youKey: 0,
}))

export function setTab(t: Tab) {
  useTabs.setState((s) => ({ tab: t, youKey: t === 'you' && s.tab === 'you' ? s.youKey + 1 : s.youKey }))
}
