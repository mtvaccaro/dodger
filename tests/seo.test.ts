import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { INDEXNOW_KEY, isPublicPage, pageInfo, run, urlPath, withSearchTags } from '../scripts/site/seo.mjs'

const page = (head: string) => `<!DOCTYPE html><html><head>${head}</head><body></body></html>`

describe('search basics', () => {
  it('maps files to paths and keeps the app out', () => {
    expect(urlPath('index.html')).toBe('/')
    expect(urlPath('curb/sweep-clock/index.html')).toBe('/curb/sweep-clock/')
    expect(isPublicPage('/app/', '')).toBe(false)
    expect(isPublicPage('/app/gps.html', '')).toBe(false)
    expect(isPublicPage('/asp/', '')).toBe(true)
    expect(isPublicPage('/draft/', '<meta name="robots" content="noindex">')).toBe(false)
  })

  it('fills a new page from its title and description', () => {
    const html = withSearchTags(page('<title>ASP today · Dodger</title><meta name="description" content="Is it on.">'), '/asp/')
    expect(html).toContain('<link rel="canonical" href="https://dodger.nyc/asp/">')
    expect(html).toContain('<meta property="og:title" content="ASP today">')
    expect(html).toContain('<meta property="og:description" content="Is it on.">')
    expect(html).toContain('<meta property="og:image" content="https://dodger.nyc/og-image.png">')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">')
  })

  it('leaves tags a page already has', () => {
    const head =
      '<title>T</title><meta name="description" content="D"><link rel="canonical" href="https://dodger.nyc/x/">' +
      '<meta property="og:title" content="Own"><meta property="og:image" content="https://dodger.nyc/x.png">'
    const html = withSearchTags(page(head), '/x/')
    expect(html.match(/rel="canonical"/g)).toHaveLength(1)
    expect(html.match(/og:title/g)).toHaveLength(1)
    expect(html).not.toContain('og:image:width')
  })

  it('refuses a page with no description', () => {
    expect(() => withSearchTags(page('<title>T</title>'), '/x/')).toThrow(/meta description/)
  })

  it('every page in site/ has its title, description and tags in the source', () => {
    const pages = ['index.html', 'help/index.html', 'privacy/index.html', 'curb/index.html', 'curb/sweep-clock/index.html']
    const titles = new Set()
    for (const p of pages) {
      const html = readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8')
      const info = pageInfo(html)
      expect(info.canonical, p).toBe(`https://dodger.nyc${urlPath(p)}`)
      expect(info.description, p).toBeTruthy()
      titles.add(info.title)
      // Nothing left for the build to fill in.
      expect(withSearchTags(html, urlPath(p)), p).toBe(html)
      // "Curb" only ever as the name The Curb.
      const meta = html.slice(0, html.indexOf('</head>')).match(/<(title|meta)[^>]*>[^<]*/g)!.join('\n')
      expect(meta.replace(/The Curb|https:\/\/[^"]+/g, ''), p).not.toMatch(/\bcurb/i)
    }
    expect(titles.size).toBe(pages.length)
  })

  it('writes the sitemap and the IndexNow key from the built pages', () => {
    const dist = mkdtempSync(join(tmpdir(), 'seo-'))
    for (const dir of ['help', 'app', 'asp']) mkdirSync(join(dist, dir))
    writeFileSync(join(dist, 'index.html'), page('<title>Home</title><meta name="description" content="H">'))
    writeFileSync(join(dist, 'help/index.html'), page('<title>Help</title><meta name="description" content="H">'))
    writeFileSync(join(dist, 'asp/index.html'), page('<title>ASP</title><meta name="description" content="A">'))
    writeFileSync(join(dist, 'app/index.html'), page('<title>App</title>'))
    writeFileSync(join(dist, 'app/gps.html'), page('<title>GPS</title>'))
    run(dist, dist)
    const xml = readFileSync(join(dist, 'sitemap.xml'), 'utf8')
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs).toEqual(['https://dodger.nyc/', 'https://dodger.nyc/asp/', 'https://dodger.nyc/help/'])
    expect(xml).toMatch(/<lastmod>\d{4}-\d\d-\d\dT/)
    expect(readFileSync(join(dist, `${INDEXNOW_KEY}.txt`), 'utf8')).toBe(INDEXNOW_KEY)
    expect(readdirSync(dist)).toContain('sitemap.xml')
  })
})
