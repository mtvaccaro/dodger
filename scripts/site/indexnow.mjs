// Tells IndexNow (Bing, Yandex, Seznam, Naver and others; Google doesn't use it) that the site's pages changed.
// Run by hand after a production deploy: `npm run indexnow`. It reads the live sitemap, checks the live key file,
// then sends every URL in one request. No account is needed: the key file the build writes is the proof.
import { INDEXNOW_KEY, ORIGIN } from './seo.mjs'

const keyLocation = `${ORIGIN}/${INDEXNOW_KEY}.txt`
const key = await fetch(keyLocation).then((r) => (r.ok ? r.text() : ''))
if (key.trim() !== INDEXNOW_KEY) {
  console.error(`${keyLocation} doesn't serve the key yet. Deploy first, then run this again.`)
  process.exit(1)
}

const sitemap = await fetch(`${ORIGIN}/sitemap.xml`).then((r) => r.text())
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
if (!urlList.length) {
  console.error('The live sitemap lists no pages.')
  process.exit(1)
}

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: new URL(ORIGIN).host, key: INDEXNOW_KEY, keyLocation, urlList }),
})
// 200 and 202 both mean accepted; 202 is the usual answer while the key is still being checked.
console.log(`IndexNow ${res.status} for ${urlList.length} URLs`)
if (res.status !== 200 && res.status !== 202) process.exit(1)
