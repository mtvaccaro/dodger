// Writes site/privacy/index.html from the app's privacy note (src/ui/privacyText.ts), so the site and the app say the
// same thing. Run `node scripts/site/privacy-page.mjs` after editing the note; tests/privacyNote.test.ts fails while
// the page is out of date. The page loads no analytics.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PRIVACY_EMAIL, PRIVACY_LEAD, PRIVACY_SECTIONS, PRIVACY_UPDATED } from '../../src/ui/privacyText.ts'

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const para = (p) =>
  `<p>${esc(p).replace(esc(PRIVACY_EMAIL), `<a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>`)}</p>`

export function renderPrivacyPage() {
  const sections = PRIVACY_SECTIONS.map(
    (s) => `<h2>${esc(s.title)}</h2>\n${s.body.map(para).join('\n')}`,
  ).join('\n\n')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- Made by scripts/site/privacy-page.mjs from src/ui/privacyText.ts. Edit those, not this file. -->
<title>Privacy · Dodger</title>
<meta name="description" content="What Dodger stores on your phone and on its server, who else sees it, and when it's deleted.">
<link rel="icon" href="/app/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/curb/curb.css">
<style>
.privacy .prose h2{margin-top:48px;font-size:clamp(22px,2.4vw,28px)}
.privacy .prose p{font-family:var(--font-sans);font-size:17px;line-height:1.6}
.privacy .story-head h1{font-size:clamp(44px,8vw,96px)}
.privacy .id{margin-top:16px;font:500 14px var(--font-mono);color:var(--text-body);word-break:break-all}
</style>
</head>
<body class="privacy">
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="dodger-mark" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#fccc0a"/><circle cx="11" cy="11.5" r="3" fill="#000"/><path d="M10 25.5c0-6 12-5.5 12-13.5V8" fill="none" stroke="#000" stroke-width="3.2" stroke-linecap="round"/><path d="M17.5 12l4.5-4.5 4.5 4.5" fill="none" stroke="#000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></symbol></svg>

<nav class="nav"><div class="in">
  <a class="mark" href="/"><svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><use href="#dodger-mark"/></svg>Dodger</a>
  <a class="btn" href="/app/">Try Dodger</a>
</div></nav>

<header class="story-head">
  <h1>Privacy</h1>
  <p class="dek">${esc(PRIVACY_LEAD)}</p>
</header>

<article class="prose">
${sections}
<p class="id" id="device" hidden></p>
<p>Updated ${esc(PRIVACY_UPDATED)}</p>
</article>

<footer><span>Dodger · Built in Brooklyn</span><span><a href="/">Dodger</a></span></footer>

<script>
// This browser's device id, if Dodger or dodger.nyc has made one here. A Home Screen app on iPhone keeps its own;
// it's shown in the app under Settings, Privacy.
try {
  const id = localStorage.getItem('dodger.deviceId')
  const el = document.getElementById('device')
  if (id && /^[\\w-]{8,64}$/.test(id)) {
    el.textContent = 'Device id in this browser: ' + id
    el.hidden = false
  }
} catch {}
</script>
</body>
</html>
`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = fileURLToPath(new URL('../../site/privacy/index.html', import.meta.url))
  writeFileSync(out, renderPrivacyPage())
  console.log('wrote', out)
}
