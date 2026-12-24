import { ChartNoAxesColumn, CircleUserRound, House, type LucideIcon } from 'lucide-react'
import { setTab, useTabs, type Tab } from './tabs.ts'

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'stats', label: 'Stats', icon: ChartNoAxesColumn },
  { id: 'you', label: 'You', icon: CircleUserRound },
]

/** The bottom row of the app frame: Home, Stats and You. Hidden while a drive, Save spot or the Victory Lap is on. */
export function TabBar() {
  const tab = useTabs((s) => s.tab)
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          aria-current={tab === id ? 'page' : undefined}
          onClick={() => {
            setTab(id)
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
