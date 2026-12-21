/**
 * Default calendars, copied from the official sources:
 * - NYC DOT ASP suspension calendars 2026 and 2027: https://www.nyc.gov/html/dot/downloads/pdf/asp-calendar-2027.pdf
 * - NYC Public Schools 2026–27 calendar: https://www.schools.nyc.gov/calendar/2026-2027-school-year-calendar
 * Snow and emergency suspensions come live from 311 (api/_lib/asp.js) and are layered on top as `CalendarEdits.live`.
 */
export type AspDay = { date: string; name: string; major?: boolean }

export type SchoolYear = { first: string; last: string; closed: string[] }

export type CalendarData = { asp: AspDay[]; schoolYears: SchoolYear[] }

const range = (from: string, to: string): string[] => {
  const out: string[] = []
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1))
    out.push(d.toISOString().slice(0, 10))
  return out
}

const asp = (name: string, dates: string[], major = false): AspDay[] =>
  dates.map((date) => ({ date, name, ...(major ? { major } : {}) }))

export const DEFAULT_CALENDAR: CalendarData = {
  asp: [
    // 2026
    ...asp("New Year's Day", ['2026-01-01'], true),
    ...asp("Three Kings' Day", ['2026-01-06']),
    ...asp('Martin Luther King Jr. Day', ['2026-01-19']),
    ...asp("Lincoln's Birthday", ['2026-02-12']),
    ...asp("Washington's Birthday / Lunar New Year's Eve", ['2026-02-16']),
    ...asp('Lunar New Year', ['2026-02-17']),
    ...asp('Ash Wednesday / Losar', ['2026-02-18']),
    ...asp('Purim', ['2026-03-03']),
    ...asp('Eid al-Fitr', range('2026-03-20', '2026-03-21')),
    ...asp('Holy Thursday / Good Friday / Passover', range('2026-04-02', '2026-04-03')),
    ...asp('Passover (7th/8th days) / Orthodox Holy Thursday', range('2026-04-08', '2026-04-09')),
    ...asp('Orthodox Good Friday', ['2026-04-10']),
    ...asp('Solemnity of the Ascension', ['2026-05-14']),
    ...asp('Shavuot', range('2026-05-22', '2026-05-23')),
    ...asp('Memorial Day', ['2026-05-25'], true),
    ...asp('Eid al-Adha', range('2026-05-27', '2026-05-28')),
    ...asp('Juneteenth', ['2026-06-19']),
    ...asp('Independence Day', range('2026-07-03', '2026-07-04'), true),
    ...asp("Tisha B'Av", ['2026-07-23']),
    ...asp('Feast of the Assumption', ['2026-08-15']),
    ...asp('Labor Day', ['2026-09-07'], true),
    ...asp('Rosh Hashanah', range('2026-09-12', '2026-09-13')),
    ...asp('Yom Kippur', ['2026-09-21']),
    ...asp('Succoth', range('2026-09-26', '2026-09-27')),
    ...asp('Shemini Atzereth', ['2026-10-03']),
    ...asp('Simchas Torah', ['2026-10-04']),
    ...asp('Columbus Day', ['2026-10-12']),
    ...asp("All Saints' Day", ['2026-11-01']),
    ...asp('Election Day', ['2026-11-03']),
    ...asp('Diwali', ['2026-11-08']),
    ...asp('Veterans Day', ['2026-11-11']),
    ...asp('Thanksgiving Day', ['2026-11-26'], true),
    ...asp('Immaculate Conception', ['2026-12-08']),
    ...asp('Christmas Day', ['2026-12-25'], true),
    // 2027
    ...asp("New Year's Day", ['2027-01-01'], true),
    ...asp("Three Kings' Day", ['2027-01-06']),
    ...asp('Martin Luther King Jr. Day', ['2027-01-18']),
    ...asp("Lunar New Year's Eve", ['2027-02-05']),
    ...asp('Lunar New Year', ['2027-02-06']),
    ...asp('Losar', ['2027-02-07']),
    ...asp('Ash Wednesday', ['2027-02-10']),
    ...asp("Lincoln's Birthday", ['2027-02-12']),
    ...asp("Washington's Birthday", ['2027-02-15']),
    ...asp('Eid al-Fitr', range('2027-03-09', '2027-03-10')),
    ...asp('Purim', ['2027-03-23']),
    ...asp('Holy Thursday', ['2027-03-25']),
    ...asp('Good Friday', ['2027-03-26']),
    ...asp('Easter', ['2027-03-28']),
    ...asp('Passover', range('2027-04-22', '2027-04-23')),
    ...asp('Passover (7th/8th days) / Orthodox Holy Thursday', range('2027-04-28', '2027-04-29')),
    ...asp('Orthodox Good Friday', ['2027-04-30']),
    ...asp('Solemnity of the Ascension', ['2027-05-06']),
    ...asp('Eid al-Adha', range('2027-05-16', '2027-05-17')),
    ...asp('Memorial Day', ['2027-05-31'], true),
    ...asp('Shavuot', range('2027-06-11', '2027-06-12')),
    ...asp('Juneteenth', range('2027-06-18', '2027-06-19')),
    ...asp('Independence Day', range('2027-07-04', '2027-07-05'), true),
    ...asp("Tisha B'Av", ['2027-08-12']),
    ...asp('Feast of the Assumption', ['2027-08-15']),
    ...asp('Labor Day', ['2027-09-06'], true),
    ...asp('Rosh Hashanah', range('2027-10-02', '2027-10-03')),
    ...asp('Columbus Day / Yom Kippur', ['2027-10-11']),
    ...asp('Succoth', range('2027-10-16', '2027-10-17')),
    ...asp('Shemini Atzereth', ['2027-10-23']),
    ...asp('Simchas Torah', ['2027-10-24']),
    ...asp('Diwali', ['2027-10-28']),
    ...asp("All Saints' Day", ['2027-11-01']),
    ...asp('Election Day', ['2027-11-02']),
    ...asp('Veterans Day', ['2027-11-11']),
    ...asp('Thanksgiving Day', ['2027-11-25'], true),
    ...asp('Immaculate Conception', ['2027-12-08']),
    ...asp('Christmas Day', range('2027-12-24', '2027-12-25'), true),
    ...asp("New Year's Day (observed)", ['2027-12-31'], true),
  ],
  schoolYears: [
    {
      first: '2026-09-10',
      last: '2027-06-28',
      closed: [
        '2026-09-21',
        '2026-10-12',
        '2026-11-11',
        ...range('2026-11-26', '2026-11-27'),
        ...range('2026-12-24', '2027-01-01'),
        '2027-01-18',
        ...range('2027-02-15', '2027-02-19'),
        '2027-03-09',
        '2027-03-26',
        ...range('2027-04-22', '2027-04-30'),
        '2027-05-17',
        '2027-05-31',
        '2027-06-08', // clerical day, no classes for most schools
        '2027-06-10',
      ],
    },
  ],
}
