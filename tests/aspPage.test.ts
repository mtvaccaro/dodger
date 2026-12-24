import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CALENDAR } from '../src/engine/calendarData.ts'
import { ASP_DAYS } from '../api/_lib/aspCalendar.js'
import { answer, cacheControl, description, headline, renderPage, sourceLine, tomorrowLine } from '../api/_lib/aspPage.js'

// Noon in New York on a date (EST, so UTC−5).
const noon = (date: string) => Date.parse(`${date}T17:00:00Z`)
const live = (now: number, days: Record<string, { suspended: boolean; reason?: string; boroughs?: string[] }>) => ({
  checkedAt: new Date(now - 10 * 60_000).toISOString(),
  days: Object.fromEntries(
    Object.entries(days).map(([date, d]) => [date, { date, suspended: d.suspended, boroughs: d.boroughs, reason: d.reason ?? '', name: '', message: '' }]),
  ),
})

describe('ASP status page answer', () => {
  it('in effect on an ordinary Monday', () => {
    const now = noon('2026-12-21')
    const a = answer({ now, status: live(now, { '2026-12-21': { suspended: false }, '2026-12-22': { suspended: false } }) })
    expect(a.today.state).toBe('on')
    expect(headline(a.today)).toBe('Alternate side parking is in effect today, Monday, Dec 21.')
    expect(a.next).toEqual({ start: '2026-12-25', end: '2026-12-25', name: 'Christmas Day' })
    expect(sourceLine(a)).toMatch(/^Checked against NYC 311’s live status at 11:50 AM/)
  })

  it('a holiday on a Sunday is not a suspension', () => {
    const now = noon('2026-10-31')
    const a = answer({ now, status: null })
    expect(a.tomorrow.state).toBe('sunday')
    expect(a.next?.start).not.toBe('2026-11-01')
    expect(a.upcoming.some((h) => h.start === '2027-02-07' || h.end === '2027-02-07')).toBe(false)
    expect(a.upcoming.every((h) => new Date(`${h.start}T12:00:00Z`).getUTCDay() !== 0)).toBe(true)
  })

  it('suspended today for a holiday on the calendar, meters too on a major one', () => {
    const now = noon('2026-12-25')
    const a = answer({ now, status: live(now, { '2026-12-25': { suspended: true, reason: 'Christmas Day' } }) })
    expect(headline(a.today)).toBe('Alternate side parking is suspended today, Friday, Dec 25, for Christmas Day.')
    expect(a.today.major).toBe(true)
    expect(renderPage(a)).toContain('parking meters are suspended too')
  })

  it('suspended today for snow from 311', () => {
    const now = noon('2026-12-22')
    const a = answer({ now, status: live(now, { '2026-12-22': { suspended: true, reason: 'snow' } }) })
    expect(a.today).toMatchObject({ state: 'suspended', reason: 'snow', live: true })
    expect(headline(a.today)).toBe('Alternate side parking is suspended today, Tuesday, Dec 22, for snow.')
  })

  it('suspended tomorrow: tomorrow line and next suspension come from 311', () => {
    const now = noon('2026-12-21')
    const a = answer({ now, status: live(now, { '2026-12-21': { suspended: false }, '2026-12-22': { suspended: true, reason: 'snow' } }) })
    expect(a.today.state).toBe('on')
    expect(description(a)).toContain('Tomorrow, Tuesday, Dec 22: suspended for snow.')
    expect(a.next).toEqual({ start: '2026-12-22', end: '2026-12-22', name: 'snow' })
    expect(description(a)).toContain('Next suspension: Tue, Dec 22 (snow).')
  })

  it('names the borough when 311 suspends some boroughs only', () => {
    const now = Date.parse('2026-12-21T15:00:00Z') // Monday 10 AM
    const queens = { suspended: true, boroughs: ['queens', 'staten-island'], reason: 'snow' }
    const status = live(now, { '2026-12-21': queens, '2026-12-22': { suspended: false, boroughs: [] } })
    const bk = answer({ now, status })
    expect(headline(bk.today)).toBe('Alternate side parking is in effect in Brooklyn today, Monday, Dec 21.')
    expect(description(bk)).toContain('Suspended today in Queens and Staten Island only.')
    const q = answer({ now, status, borough: 'queens' })
    expect(headline(q.today)).toBe('Alternate side parking is suspended in Queens today, Monday, Dec 21, for snow.')
    // A citywide suspension doesn't name a borough.
    const all = { suspended: true, boroughs: ['manhattan', 'bronx', 'brooklyn', 'queens', 'staten-island'], reason: 'snow' }
    const city = answer({ now, status: live(now, { '2026-12-22': all }) })
    expect(tomorrowLine(city.tomorrow)).toBe('Tomorrow, Tuesday, Dec 22: suspended for snow.')
    const tq = answer({ now, status: live(now, { '2026-12-22': { ...queens, boroughs: ['queens'] } }) })
    expect(tomorrowLine(tq.tomorrow)).toBe('Tomorrow, Tuesday, Dec 22: in effect in Brooklyn. Suspended in Queens only.')
    expect(tq.next?.start).not.toBe('2026-12-22')
  })

  it('no Redis: answers from the calendar and says so', () => {
    const now = noon('2026-12-24')
    const a = answer({ now, status: null })
    expect(a.live).toBe(false)
    expect(headline(a.today)).toBe('Alternate side parking is in effect today, Thursday, Dec 24.')
    expect(a.tomorrow).toMatchObject({ state: 'suspended', reason: 'Christmas Day' })
    expect(sourceLine(a)).toMatch(/couldn’t reach 311’s live status/)
  })

  it('ignores a live status older than six hours', () => {
    const now = noon('2026-12-22')
    const old = { ...live(now, { '2026-12-22': { suspended: true, reason: 'snow' } }), checkedAt: new Date(now - 7 * 3_600_000).toISOString() }
    const a = answer({ now, status: old })
    expect(a.live).toBe(false)
    expect(a.today.state).toBe('on')
  })

  it('Sunday has no alternate side parking', () => {
    const a = answer({ now: noon('2026-12-27'), status: null })
    expect(headline(a.today)).toBe('Alternate side parking isn’t in effect today, Sunday, Dec 27. It never runs on Sundays.')
  })

  it('uses the New York date just after midnight', () => {
    // 12:30 AM Dec 25 in New York is 05:30 UTC.
    const a = answer({ now: Date.parse('2026-12-25T05:30:00Z'), status: null })
    expect(a.today.date).toBe('2026-12-25')
  })

  it('lists the next 12 months of holidays, with consecutive days merged', () => {
    const a = answer({ now: noon('2026-12-21'), status: null })
    expect(a.upcoming[0]).toEqual({ start: '2026-12-25', end: '2026-12-25', name: 'Christmas Day' })
    expect(a.upcoming).toContainEqual({ start: '2027-03-09', end: '2027-03-10', name: 'Eid al-Fitr' })
    expect(a.upcoming.at(-1)!.start <= '2027-12-21').toBe(true)
  })
})

describe('ASP status page HTML', () => {
  it('has the answer, canonical, Open Graph and WebPage JSON-LD without JavaScript', () => {
    const now = noon('2026-12-21')
    const html = renderPage(answer({ now, status: null }))
    expect(html).toContain('<h1><span class="on">Alternate side parking is in effect today, Monday, Dec 21.</span></h1>')
    expect(html).toContain('<link rel="canonical" href="https://dodger.nyc/asp/">')
    expect(html).toContain('<meta property="og:title"')
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1])
    expect(ld['@type']).toBe('WebPage')
    expect(ld.headline).toBe('Alternate side parking is in effect today, Monday, Dec 21.')
    expect(html).not.toContain("FAQPage")
    expect(html).not.toMatch(/(?<!the )\bcurb\b(?![./])/i)
    expect(html).toContain('Not affiliated with NYC DOT, DSNY or 311.')
  })

  it('stays in step with the app’s calendar', () => {
    expect(ASP_DAYS).toEqual(DEFAULT_CALENDAR.asp.map((d) => (d.major ? [d.date, d.name, true] : [d.date, d.name])))
  })
})

describe('cache headers', () => {
  it('five minutes at the edge in the day', () => {
    expect(cacheControl(noon('2026-12-21'))).toBe('public, max-age=60, s-maxage=300, stale-while-revalidate=600')
  })
  it('never past New York midnight', () => {
    // 11:58 PM EST.
    expect(cacheControl(Date.parse('2026-12-22T04:58:00Z'))).toBe('public, max-age=60, s-maxage=120')
    // 11:58 PM EDT.
    expect(cacheControl(Date.parse('2026-07-02T03:58:00Z'))).toBe('public, max-age=60, s-maxage=120')
  })
})

describe('GET /asp/', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('serves the calendar answer as HTML when Redis is not configured', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
    vi.stubEnv('KV_REST_API_URL', '')
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.KV_REST_API_URL
    const { GET } = await import('../api/asp/page.js')
    const res = await GET()
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=/)
    const html = await res.text()
    expect(html).toMatch(/<h1><span class="(on|off)">Alternate side parking (is|isn’t) /)
    expect(html).toContain('couldn’t reach 311’s live status')
  })
})
