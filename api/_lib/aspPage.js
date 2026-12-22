/**
 * The public "Is alternate side parking in effect today?" page, rendered on the server so the answer is in the HTML
 * that is served (crawlers and AI answer engines mostly don't run JavaScript).
 *
 * Sources, in order: 311's live status that api/_lib/asp.js polls into Redis (`asp:status`, today and the next two
 * days), then NYC DOT's published suspension calendar (api/_lib/aspCalendar.js, generated from
 * src/engine/calendarData.ts). A day is suspended if either says so, the same rule the app's Calendar uses. Sundays
 * never have alternate side parking. It answers for one borough (Brooklyn unless the request names another); when 311
 * suspends some boroughs only, the page names the borough and says which ones are suspended.
 *
 * The page lives at ASP_PATH. To move it (to /curb/asp/, say), change ASP_PATH here, the two rewrites in vercel.json,
 * and the links in site/index.html and site/curb/index.html.
 */
import { ASP_DAYS } from './aspCalendar.js'
import { BOROUGHS, BOROUGH_NAMES, DEFAULT_BOROUGH, boroughList, suspendedIn } from './boroughs.js'

export const ASP_PATH = '/asp/'
export const SITE = 'https://dodger.nyc'
const SOURCE_311 = 'https://portal.311.nyc.gov/'
const SOURCE_DOT = 'https://www.nyc.gov/html/dot/downloads/pdf/asp-calendar-2027.pdf'
/** Live status older than this counts as unavailable. Polls run every 30 minutes from 5 AM to midnight. */
const STALE_MS = 6 * 3_600_000

/** @typedef {import('./asp.js').Status} Status */
/**
 * @typedef {{ date: string, state: 'on' | 'suspended' | 'sunday', reason: string, major: boolean, live: boolean,
 *   only: string[], borough: string }} Day
 *   `reason`: what follows "suspended for" ("Christmas Day", "snow"), or '' when there's nothing to name.
 *   `live`: 311's live status covered this day. `only`: the boroughs 311 suspended when that's some but not all five,
 *   else empty. `borough`: the borough the page answers for.
 * @typedef {{ start: string, end: string, name: string }} Holiday consecutive days with one name, merged; `name` is
 *   '' for a live suspension 311 gave no reason for
 * @typedef {{ today: Day, tomorrow: Day, next: Holiday | null, upcoming: Holiday[], live: boolean,
 *   checkedAt: string | null, now: number }} Answer
 */

const CALENDAR = new Map(ASP_DAYS.map(([date, name, major]) => [date, { name, major: !!major }]))

const NY_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
/** YYYY-MM-DD in New York. */
export const nyDate = (t) => NY_DATE.format(new Date(t))
/** YYYY-MM-DD plus n days. */
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay()

/**
 * Today, tomorrow, the next suspension and the coming year's holidays.
 * @param {{ now: number, status: Status | null, borough?: string }} input `status` is null when Redis is down or
 *   not configured; `borough` defaults to Brooklyn.
 * @returns {Answer}
 */
export function answer({ now, status, borough = DEFAULT_BOROUGH }) {
  const fresh = !!status?.checkedAt && now - Date.parse(status.checkedAt) < STALE_MS
  const liveDays = fresh ? (status?.days ?? {}) : {}
  const today = nyDate(now)
  const day = (date) => dayOf(date, liveDays[date], borough)
  const upcoming = holidaysBetween(today, addDays(today, 365))
  const t = day(today)
  const tm = day(addDays(today, 1))
  // The next suspension after today: a live one tomorrow or the day after counts, ahead of the calendar.
  const liveNext = Object.values(liveDays)
    .filter((d) => d.date > today && suspendedIn(d, borough) && !CALENDAR.has(d.date))
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  const calNext = upcoming.find((h) => h.start > today) ?? null
  const next =
    liveNext && (!calNext || liveNext.date < calNext.start)
      ? { start: liveNext.date, end: liveNext.date, name: reasonName(liveNext.reason) }
      : calNext
  return { today: t, tomorrow: tm, next, upcoming, live: fresh, checkedAt: fresh ? status.checkedAt : null, now }
}

/**
 * @param {string} date @param {import('./asp.js').DayStatus | undefined} live @param {string} borough
 * @returns {Day}
 */
function dayOf(date, live, borough) {
  const cal = CALENDAR.get(date)
  const base = { date, major: !!cal?.major, live: !!live, only: [], borough }
  // ASP never runs on Sundays, so a holiday that lands on one suspends nothing.
  if (weekdayOf(date) === 0) return { ...base, state: 'sunday', reason: '' }
  if (cal) return { ...base, state: 'suspended', reason: cal.name }
  // A day stored before 311's boroughs were kept (no list) can't say which: no split.
  const covered = live?.suspended && Array.isArray(live.boroughs) ? BOROUGHS.filter((b) => suspendedIn(live, b)) : []
  const only = covered.length && covered.length < BOROUGHS.length ? covered : []
  if (suspendedIn(live, borough))
    return { ...base, only, state: 'suspended', reason: live?.reason === 'Suspended' ? '' : (live?.reason ?? '') }
  return { ...base, only, state: 'on', reason: '' }
}

/** " in Brooklyn" when 311 suspended some boroughs only that day, so the answer says whose it is. */
const where = (/** @type {Day} */ d) => (d.only.length ? ` in ${BOROUGH_NAMES[d.borough] ?? d.borough}` : '')

/** "Suspended today in Queens and Staten Island only." when 311 suspended some boroughs only, else ''. */
export function onlyLine(/** @type {Day} */ d, /** @type {string} */ when) {
  return d.only.length ? `Suspended${when ? ` ${when}` : ''} in ${boroughList(d.only)} only.` : ''
}

const reasonName = (r) => (r === 'Suspended' ? '' : r)

/** Calendar holidays from `from` through `to`, with consecutive same-name days merged. */
export function holidaysBetween(from, to) {
  /** @type {Holiday[]} */
  const out = []
  for (const [date, name] of ASP_DAYS) {
    // Sundays never have ASP, so a holiday on one isn't a suspension; a run of days spans the Sunday it skips.
    if (date < from || date > to || weekdayOf(date) === 0) continue
    const last = out.at(-1)
    const next = last && addDays(last.end, 1)
    const follows = last && (next === date || (weekdayOf(next) === 0 && addDays(next, 1) === date))
    if (last && last.name === name && follows) last.end = date
    else out.push({ start: date, end: date, name })
  }
  return out
}

// ---------- Words ----------

const fmt = (opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts })
const LONG = fmt({ weekday: 'long', month: 'short', day: 'numeric' })
const SHORT = fmt({ weekday: 'short', month: 'short', day: 'numeric' })
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })
const at = (date) => new Date(`${date}T12:00:00Z`)
/** "Monday, Dec 21" */
export const longDate = (date) => LONG.format(at(date))
/** "Fri, Dec 25" */
export const shortDate = (date) => SHORT.format(at(date))
const range = (h) => (h.start === h.end ? shortDate(h.start) : `${shortDate(h.start)} to ${shortDate(h.end)}`)

/** "for Christmas Day", "for snow", or '' */
const forReason = (r) => (r ? ` for ${r}` : '')

/** The page's first sentence: the answer for today. */
export function headline(/** @type {Day} */ d) {
  const when = `today, ${longDate(d.date)}`
  if (d.state === 'suspended')
    return `Alternate side parking is suspended${where(d)} ${when}${d.reason ? `, for ${d.reason}` : ''}.`
  if (d.state === 'sunday') return `Alternate side parking isn’t in effect ${when}. It never runs on Sundays.`
  return `Alternate side parking is in effect${where(d)} ${when}.`
}

/** "Tomorrow, Tuesday, Dec 22: in effect." */
export function tomorrowLine(/** @type {Day} */ d) {
  const what =
    d.state === 'suspended'
      ? `suspended${where(d)}${forReason(d.reason)}`
      : d.state === 'sunday'
        ? 'not in effect (Sunday)'
        : `in effect${where(d)}`
  const only = onlyLine(d, '')
  return `Tomorrow, ${longDate(d.date)}: ${what}.${only ? ` ${only}` : ''}`
}

export function nextLine(/** @type {Holiday | null} */ h) {
  if (!h) return 'No more suspensions are on the published calendar yet.'
  return `Next suspension: ${range(h)}${h.name ? ` (${h.name})` : ''}.`
}

/** Where the answer came from, and when it was checked. */
export function sourceLine(/** @type {Answer} */ a) {
  if (a.live && a.checkedAt)
    return `Checked against NYC 311’s live status at ${TIME.format(new Date(a.checkedAt))} and NYC DOT’s published suspension calendar.`
  return 'From NYC DOT’s published suspension calendar. We couldn’t reach 311’s live status just now, so a snow or emergency suspension may not show here yet.'
}

/** The meta description: the answer plus tomorrow, under ~160 characters. */
export function description(/** @type {Answer} */ a) {
  const only = onlyLine(a.today, 'today')
  return `${headline(a.today)}${only ? ` ${only}` : ''} ${tomorrowLine(a.tomorrow)} ${nextLine(a.next)}`.slice(0, 300)
}

// ---------- Page ----------

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const TITLE = 'Is alternate side parking in effect today? NYC ASP status · Dodger'

/** The whole page. @param {Answer} a */
export function renderPage(a) {
  const url = SITE + ASP_PATH
  const desc = description(a)
  const modified = a.checkedAt ?? new Date(a.now).toISOString()
  const t = a.today
  const tone = t.state === 'on' ? 'on' : 'off'
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': url,
    url,
    name: 'Is alternate side parking in effect today?',
    headline: headline(t),
    description: desc,
    inLanguage: 'en-US',
    dateModified: modified,
    about: { '@type': 'Thing', name: 'Alternate side parking in New York City' },
    spatialCoverage: { '@type': 'City', name: 'New York' },
    isBasedOn: [SOURCE_311, SOURCE_DOT],
    isPartOf: { '@type': 'WebSite', name: 'Dodger', url: SITE + '/' },
    publisher: { '@type': 'Organization', name: 'Dodger', url: SITE + '/' },
  }
  const years = new Map()
  for (const h of a.upcoming) {
    const y = h.start.slice(0, 4)
    if (!years.has(y)) years.set(y, [])
    years.get(y).push(h)
  }
  const lists = [...years]
    .map(
      ([y, hs]) => `<h3>${y}</h3>
<ul class="days">
${hs.map((h) => `  <li><time datetime="${h.start}">${esc(range(h))}</time><span>${esc(h.name)}</span></li>`).join('\n')}
</ul>`,
    )
    .join('\n')
  const only = onlyLine(t, 'today')
  const major =
    (only ? `\n  <p class="sub">${esc(only)}</p>` : '') +
    (t.state === 'suspended' && t.major
      ? `\n  <p class="sub">It’s a major legal holiday, so parking meters are suspended too.</p>`
      : '')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(TITLE)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dodger">
<meta property="og:url" content="${url}">
<meta property="og:title" content="Is alternate side parking in effect today?">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#080d12">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Gabarito:wght@400..900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/curb/curb.css">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
<style>
.asp .story-head h1{font-size:clamp(36px,6.4vw,76px);line-height:1;max-width:14em}
.asp .story-head h1 .on{color:var(--accent)}
.asp .story-head h1 .off{color:#ffd60a}
.asp .facts{max-width:var(--wide);margin:28px auto 0;padding:0 max(5vw,16px);display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.asp .fact{padding:16px 18px;border-radius:var(--r-md);background:var(--bg-card);font-size:17px;line-height:1.45}
.asp .sub,.asp .src{max-width:var(--wide);margin:18px auto 0;padding:0 max(5vw,16px);font-size:15px;line-height:1.55;color:var(--text-body)}
.asp .src a,.asp .prose a{color:var(--text-primary);text-decoration-color:var(--accent);text-underline-offset:3px}
.asp .prose h2{margin-top:56px;font-size:clamp(24px,2.6vw,30px)}
.asp .prose h3{margin-top:28px;font-size:18px;font-weight:700;color:var(--text-body)}
.asp .prose p{font-family:var(--font-sans);font-size:17px;line-height:1.6;color:var(--text-body)}
.asp .days{list-style:none;margin:10px 0 0;padding:0}
.asp .days li{display:flex;gap:16px;padding:10px 0;border-bottom:1px solid var(--border-subtle);font-size:16px;line-height:1.4}
.asp .days time{flex:none;width:12.5em;color:var(--text-primary);font-variant-numeric:tabular-nums}
.asp .days span{color:var(--text-body)}
.asp .try{margin-top:40px}
.asp .prose .note{margin-top:24px;font-size:14.5px;color:var(--text-tertiary)}
@media(max-width:600px){.asp .facts{grid-template-columns:minmax(0,1fr)}.asp .days li{flex-direction:column;gap:2px}.asp .days time{width:auto}}
</style>
<script src="/mp.js"></script>
</head>
<body class="asp">
<nav class="nav"><div class="in">
  <a class="mark" href="/"><span class="wm" role="img" aria-label="Dodger"></span></a>
  <a class="btn" href="/app/">Try Dodger</a>
</div></nav>

<main>
<header class="story-head">
  <h1><span class="${tone}">${esc(headline(t))}</span></h1>
</header>
<div class="facts">
  <p class="fact">${esc(tomorrowLine(a.tomorrow))}</p>
  <p class="fact">${esc(nextLine(a.next))}</p>
</div>${major}
<p class="src">${esc(sourceLine(a))} Sources: <a href="${SOURCE_311}">NYC 311</a>, <a href="${SOURCE_DOT}">NYC DOT</a>.</p>

<article class="prose">
<h2>Alternate side parking holidays</h2>
<p>Every suspension on NYC DOT’s calendar for the next 12 months. The city can also suspend alternate side parking for snow or an emergency; this page shows those once 311 announces them.</p>
${lists}

<h2>When it’s suspended</h2>
<p>A suspension lifts the street-cleaning rule only. Meters and the sign’s other rules still apply, except on major legal holidays, when meters are suspended too. Temporary signs for construction or filming still apply. The posted sign always wins.</p>

<p class="try">In Brooklyn, Dodger reminds you before each sweep and tells you when one is called off. <a href="/app/">Try Dodger</a></p>
<p class="note">Dodger is in beta and may make mistakes. Not affiliated with NYC DOT, DSNY or 311.</p>
</article>
</main>

<footer><span>Dodger · Built in Brooklyn</span><span><a href="/curb/">The Curb</a> · <a href="/help/">Help</a> · <a href="/">Dodger</a></span></footer>
</body>
</html>
`
}

/**
 * Cache-Control for the page: 5 minutes at the edge, but never past New York midnight, so "today" doesn't outlive
 * the day.
 */
export function cacheControl(now) {
  const tomorrow = addDays(nyDate(now), 1)
  // New York midnight as an instant: UTC midnight plus 4 or 5 hours, whichever lands on the new date at 00:xx.
  let midnight = Date.parse(`${tomorrow}T04:00:00Z`)
  if (nyDate(midnight) !== tomorrow) midnight += 3_600_000
  const left = Math.max(1, Math.floor((midnight - now) / 1000))
  const edge = Math.min(300, left)
  const swr = Math.max(0, Math.min(600, left - edge))
  return `public, max-age=${Math.min(60, left)}, s-maxage=${edge}${swr ? `, stale-while-revalidate=${swr}` : ''}`
}
