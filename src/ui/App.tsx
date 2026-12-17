import { usePrefs } from '../store/prefs.ts'
import { Home } from './Home.tsx'
import { Onboarding } from './Onboarding.tsx'

export default function App() {
  const onboarded = usePrefs((p) => p.onboarded && !!p.home)
  return onboarded ? <Home /> : <Onboarding />
}
