// Writes site/privacy/index.html from the app's privacy note (src/ui/privacyText.ts), so the site and the app say the
// same thing. Run `node scripts/site/privacy-page.mjs` after editing the note; tests/privacyNote.test.ts fails while
// the page is out of date. The page loads no analytics.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  PRIVACY_CARDS,
  PRIVACY_EMAIL,
  PRIVACY_HEADLINE,
  PRIVACY_ID_HELP,
  PRIVACY_ID_TITLE,
  PRIVACY_LEAD,
  PRIVACY_UPDATED,
} from '../../src/ui/privacyText.ts'

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const linked = (t) => esc(t).replace(esc(PRIVACY_EMAIL), `<a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>`)
const detail = (d) => `<p>${d.name ? `<strong>${esc(d.name)}.</strong> ` : ''}${linked(d.text)}</p>`

export function renderPrivacyPage() {
  // The app's cards, opened: the same headings, the one-line summary, then every detail.
  const sections = PRIVACY_CARDS.map(
    (c) => `<h2>${esc(c.title)}</h2>\n<p class="sum">${esc(c.summary)}</p>\n${c.details.map(detail).join('\n')}`,
  ).join('\n\n')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- Made by scripts/site/privacy-page.mjs from src/ui/privacyText.ts. Edit those, not this file. -->
<title>Privacy · Dodger</title>
<meta name="description" content="What Dodger stores on your phone and on its server, who else sees it, and when it's deleted.">
<link rel="canonical" href="https://dodger.nyc/privacy/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dodger">
<meta property="og:url" content="https://dodger.nyc/privacy/">
<meta property="og:title" content="Privacy: what Dodger stores and who sees it">
<meta property="og:description" content="What Dodger stores on your phone and on its server, who else sees it, and when it's deleted.">
<meta property="og:image" content="https://dodger.nyc/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The Dodger logo on yellow, with the line &quot;Alternate side parking, handled.&quot;">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#080d12">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Gabarito:wght@400..900&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/curb/curb.css">
<style>
.privacy .prose h2{margin-top:48px;font-size:clamp(22px,2.4vw,28px)}
.privacy .prose p{font-family:var(--font-sans);font-size:17px;line-height:1.6}
.privacy .story-head h1{font-size:clamp(44px,8vw,96px)}
.privacy .prose p.sum{color:var(--text-primary);font-weight:600}
.privacy .prose p strong{font-weight:700}
.privacy .id{font:500 14px var(--font-mono);color:var(--text-body);word-break:break-all}
.privacy .updated{margin-top:48px;font-size:14px;color:var(--text-tertiary)}
</style>
</head>
<body class="privacy">
<nav class="nav"><div class="in">
  <a class="mark" href="/"><span class="wm" role="img" aria-label="Dodger"></span></a>
  <a class="btn" href="/app/">Try Dodger</a>
</div></nav>

<header class="story-head">
  <h1>${esc(PRIVACY_HEADLINE)}</h1>
  <p class="dek">${esc(PRIVACY_LEAD)}</p>
</header>

<article class="prose">
${sections}

<h2>${esc(PRIVACY_ID_TITLE)}</h2>
<p>${linked(PRIVACY_ID_HELP.replace('this ID', 'your device ID'))} In the app it’s under You, Privacy.</p>
<p class="id" id="device" hidden></p>
<p class="updated">Updated ${esc(PRIVACY_UPDATED)}</p>
</article>

<footer><span>Dodger · Built in Brooklyn</span><span><a href="/">Dodger</a></span></footer>

<script>
// This browser's device id, if Dodger or dodger.nyc has made one here. A Home Screen app on iPhone keeps its own;
// it's shown in the app under You, Privacy.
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
