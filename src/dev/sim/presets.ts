import type { LngLat } from '../../engine/geo.ts'

/** A car spot and a home a few blocks apart: a short, typical search. */
export type Preset = { name: string; car: LngLat; home: LngLat }

/** Built in: at least one per borough, and the places Matt named. sim.html adds his own to localStorage. */
export const PRESETS: Preset[] = [
  { name: 'Brooklyn: Park Slope', car: [-73.9787, 40.6752], home: [-73.9765, 40.6742] },
  { name: 'Brooklyn: Canarsie', car: [-73.9035, 40.6405], home: [-73.8985, 40.6368] },
  { name: 'Manhattan: Upper West Side', car: [-73.9765, 40.7877], home: [-73.9745, 40.7836] },
  { name: 'Manhattan: Washington Heights', car: [-73.9375, 40.8475], home: [-73.9345, 40.8512] },
  { name: 'Queens: Astoria', car: [-73.9196, 40.7625], home: [-73.9128, 40.7668] },
  { name: 'Queens: Jackson Heights', car: [-73.8832, 40.7522], home: [-73.8885, 40.7496] },
  { name: 'Queens: the Rockaways', car: [-73.8372, 40.5801], home: [-73.8425, 40.5786] },
  { name: 'Bronx: Riverdale', car: [-73.9082, 40.8899], home: [-73.9051, 40.8868] },
  { name: 'Bronx: Mott Haven', car: [-73.9232, 40.8091], home: [-73.9183, 40.8114] },
  { name: 'Staten Island: St. George', car: [-74.0792, 40.6421], home: [-74.0828, 40.6394] },
]
