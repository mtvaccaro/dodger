// Puts the Mixpanel project token into the built landing page (dist/index.html), the way Vite does for the app.
// The token is public: it only lets a page send events. Without VITE_MIXPANEL_TOKEN the placeholder stays and the
// page sends nothing.
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../../dist/index.html', import.meta.url)
const token = process.env.VITE_MIXPANEL_TOKEN ?? ''
if (token) {
  const html = readFileSync(file, 'utf8')
  writeFileSync(file, html.replaceAll('%MIXPANEL_TOKEN%', token))
}
