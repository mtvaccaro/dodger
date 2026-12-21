import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PRIVACY_CARDS, PRIVACY_EMAIL, PRIVACY_LEAD } from '../src/ui/privacyText.ts'
import { REPORT_REASONS } from '../src/ui/report.ts'

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const page = read('site/help/index.html')
// The page's text with tags dropped, so a check reads like the copy.
const text = page.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '')

describe('help page', () => {
  it('says what Dodger stores in the privacy note’s own words', () => {
    expect(text).toContain(PRIVACY_LEAD)
    for (const c of PRIVACY_CARDS) {
      expect(text).toContain(c.title)
      expect(text).toContain(c.summary)
    }
    expect(page).toContain('href="/privacy/"')
  })

  it('uses the same contact address as the privacy note', () => {
    expect(page).toContain(`mailto:${PRIVACY_EMAIL}`)
  })

  it('names the report reasons the app offers', () => {
    expect(text).toContain('This looks wrong')
    for (const r of REPORT_REASONS.slice(0, 3)) expect(text.toLowerCase()).toContain(r.toLowerCase())
  })

  it('never says curb', () => {
    expect(text).not.toMatch(/\bcurb/i)
  })

  it('is built into dist and linked from the landing page footer and Settings', () => {
    expect(read('package.json')).toMatch(/site\/help/)
    expect(read('site/index.html')).toContain('href="/help/"')
    expect(read('src/ui/SettingsPanel.tsx')).toContain('href="/help/"')
  })
})
