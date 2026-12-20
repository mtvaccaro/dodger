// Puts the Mixpanel project token into the built landing page script (dist/mp.js), the way Vite does for the app.
// The token is public: it only lets a page send events. Without VITE_MIXPANEL_TOKEN the placeholder stays and the
// pages send nothing.
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../../dist/mp.js', import.meta.url)
const token = process.env.VITE_MIXPANEL_TOKEN ?? ''
if (token) writeFileSync(file, readFileSync(file, 'utf8').replaceAll('%MIXPANEL_TOKEN%', token))
