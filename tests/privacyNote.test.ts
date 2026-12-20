import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderPrivacyPage } from '../scripts/site/privacy-page.mjs'

describe('privacy note', () => {
  it('site/privacy/index.html matches the app text (run node scripts/site/privacy-page.mjs)', () => {
    const page = readFileSync(new URL('../site/privacy/index.html', import.meta.url), 'utf8')
    expect(page).toBe(renderPrivacyPage())
  })

  it('the build copies the privacy page and the landing page links to it', () => {
    const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    expect(pkg).toMatch(/site\/privacy/)
    const landing = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8')
    expect(landing).toContain('href="/privacy/"')
  })
})
