// Search basics for the built site, run by `npm run build` after site/ is copied into dist/.
// - Every public page (each .html under dist/ outside /app/) gets the tags a search engine or a link preview needs.
//   Pages set their own title and description; anything else missing (canonical, og:*, twitter:card) is filled in
//   from those, so a new page such as /asp/ is covered without editing this script.
// - Writes dist/sitemap.xml from the same pages, with lastmod from the source file's last commit (build time when
//   git has no answer, as on a shallow clone).
// - Writes the IndexNow key file. `node scripts/site/indexnow.mjs` pings IndexNow after a deploy.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ORIGIN = 'https://dodger.nyc'
// IndexNow keys are public by design: the key file proves the pings come from whoever controls the site.
export const INDEXNOW_KEY = 'f5aa7ab3b2b8f241c7a8ee830532b687'
const OG_IMAGE = `${ORIGIN}/og-image.png`
const OG_IMAGE_ALT = 'The Dodger logo on yellow, with the line "Alternate side parking, handled."'

// Never in the sitemap: the app and anything under it, and pages that ask not to be indexed.
export function isPublicPage(path, html) {
  if (path === '/app/' || path.startsWith('/app/')) return false
  return !/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)
}

/** dist-relative file (posix) → URL path: curb/index.html → /curb/, about.html → /about.html */
export function urlPath(rel) {
  const p = '/' + rel.split(sep).join('/')
  return p.endsWith('/index.html') ? p.slice(0, -'index.html'.length) : p
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

function metaContent(html, attr, name) {
  const m = html.match(new RegExp(`<meta\\s+${attr}="${name}"\\s+content="([^"]*)"`, 'i'))
  return m ? unesc(m[1]) : null
}

/** Reads what a page says about itself. */
export function pageInfo(html) {
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1]
  return {
    title: title ? unesc(title.trim()) : null,
    description: metaContent(html, 'name', 'description'),
    canonical: html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i)?.[1] ?? null,
  }
}

/** Adds the tags a page is missing, just before </head>. Tags the page already has are left alone. */
export function withSearchTags(html, path) {
  const { title, description, canonical } = pageInfo(html)
  if (!title || !description) throw new Error(`${path} needs a <title> and a meta description`)
  const url = canonical ?? ORIGIN + path
  const og = (p) => metaContent(html, 'property', p)
  const add = []
  if (!canonical) add.push(`<link rel="canonical" href="${url}">`)
  const ogTags = [
    ['og:type', 'website'],
    ['og:site_name', 'Dodger'],
    ['og:url', url],
    ['og:title', title.replace(/ · (Dodger|The Curb)$/, '')],
    ['og:description', description],
    ['og:image', OG_IMAGE],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
    ['og:image:alt', OG_IMAGE_ALT],
  ]
  // A page that sets its own image keeps its own size and alt text.
  const ownImage = og('og:image') !== null
  for (const [p, v] of ogTags) {
    if (ownImage && p.startsWith('og:image:')) continue
    if (og(p) === null) add.push(`<meta property="${p}" content="${esc(v)}">`)
  }
  if (metaContent(html, 'name', 'twitter:card') === null) add.push('<meta name="twitter:card" content="summary_large_image">')
  if (!add.length) return html
  return html.replace(/<\/head>/i, `${add.join('\n')}\n</head>`)
}

/** Last commit that touched the file, as an ISO date; null when git doesn't know it. */
export function gitDate(file, cwd) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', file], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return out || null
  } catch {
    return null
  }
}

/** Served by a Vercel function, so not in dist/: `/asp/` (`api/asp/page.js`). */
export const FUNCTION_PAGES = ['/asp/']

export function sitemapXml(pages) {
  const urls = pages
    .map((p) => `  <url>\n    <loc>${ORIGIN}${p.path}</loc>\n    <lastmod>${p.lastmod}</lastmod>\n  </url>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

function htmlFiles(dir, root = dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return htmlFiles(full, root)
    return name.endsWith('.html') ? [relative(root, full)] : []
  })
}

export function run(dist, repo) {
  const buildTime = new Date().toISOString()
  const pages = []
  for (const rel of htmlFiles(dist).sort()) {
    const path = urlPath(rel)
    const file = join(dist, rel)
    const html = readFileSync(file, 'utf8')
    if (!isPublicPage(path, html)) continue
    writeFileSync(file, withSearchTags(html, path))
    const source = join('site', rel)
    const lastmod = (existsSync(join(repo, source)) && gitDate(source, repo)) || buildTime
    pages.push({ path, lastmod })
  }
  // Pages a function renders (vercel.json rewrites) have no .html in dist/; list them by hand. Changes daily.
  for (const path of FUNCTION_PAGES) if (!pages.some((p) => p.path === path)) pages.push({ path, lastmod: buildTime })
  // The home page first, then the rest by path.
  pages.sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)))
  writeFileSync(join(dist, 'sitemap.xml'), sitemapXml(pages))
  writeFileSync(join(dist, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY)
  return pages
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = fileURLToPath(new URL('../../', import.meta.url))
  const pages = run(join(repo, 'dist'), repo)
  console.log(`sitemap.xml: ${pages.map((p) => p.path).join(' ')}`)
}
