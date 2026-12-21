import { ChartNoAxesColumn, CircleUserRound, House, type LucideIcon } from 'lucide-react'

export type Tab = 'home' | 'stats' | 'you'

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'stats', label: 'Stats', icon: ChartNoAxesColumn },
  { id: 'you', label: 'You', icon: CircleUserRound },
]

/** The bottom row of the app frame: Home, Stats and You. Hidden while a drive, Save spot or the Victory Lap is on. */
export function TabBar({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          aria-current={tab === id ? 'page' : undefined}
          onClick={() => {
            onTab(id)
            // Tapping the tab you're on takes the page back to its top.
            if (tab === id) document.querySelector('.tab-page, .home-page')?.scrollTo({ top: 0, behavior: 'smooth' })
          }}
        >
          <Icon size={24} strokeWidth={tab === id ? 2.4 : 1.8} aria-hidden />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
