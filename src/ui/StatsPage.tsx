import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  addMonths,
  liveStay,
  monthOf,
  monthSummary,
  records,
  type DayMark,
  type MonthSummary,
  type Records,
  type Ym,
} from '../engine/record.ts'
import { computeStats } from '../engine/stats.ts'
import { nyInstant } from '../engine/time.ts'
import { useParking, type ParkedCar } from '../store/parking.ts'
import { track } from './analytics.ts'
import { Button } from './Button.tsx'
import { setTab } from './tabs.ts'
import { fmtPast, fmtStay, fmtWhen, shortStreet } from './format.ts'

/**
 * The Stats tab: the stay the car is in now, this month against last month with a day strip, and personal records.
 * Everything comes from the parked car and the move history on the device. A stay counts only up to its move time,
 * and no number resets to zero.
 */
export function StatsPage() {
  const car = useParking((s) => s.car)
  const history = useParking((s) => s.history)
  const loaded = useParkingLoaded()
  const now = useNow(60_000)

  // Once the saved spots have loaded from IndexedDB, so the event doesn't report an empty record.
  const viewed = useRef(false)
  useEffect(() => {
    if (viewed.current || !loaded) return
    viewed.current = true
    const first = Math.min(...[...history, ...(car ? [car] : [])].map((s) => s.parkedAt.getTime()))
    track('stats_viewed', {
      parked: !!car,
      moves_total: history.length,
      days_since_first_spot: isFinite(first) ? Math.floor((Date.now() - first) / 86400_000) : null,
    })
  }, [car, history, loaded])

  const month = useMemo(() => monthSummary(history, car, monthOf(now), now), [history, car, now])
  const last = useMemo(() => monthSummary(history, car, addMonths(monthOf(now), -1), now), [history, car, now])
  const rec = useMemo(() => records(history, car, now), [history, car, now])
  const stats = useMemo(() => computeStats(history, now, car), [history, car, now])

  return (
    <main className="tab-page">
      <h1 className="page-title">Your parking record</h1>
      {!car && !history.length ? (
        <section className="stat-card quiet">
          <h3>Your record starts with a saved spot</h3>
          <p className="hint">Save where you parked on Home.</p>
          <Button variant="primary" onClick={() => setTab('home')}>
            Go to Home
          </Button>
        </section>
      ) : (
        <>
          {car ? <StayCard car={car} now={now} /> : <p className="hint">No spot saved right now.</p>}
          {!history.length ? (
            <section className="stat-card quiet">
              <h3>Your first record comes when you move</h3>
              <p className="hint">Tap Moved the car on Home when you leave. This stay becomes your first record.</p>
            </section>
          ) : (
            <>
              <MonthCard month={month} last={last} />
              <RecordsCard rec={rec} now={now} />
              {stats.mvpBlocks.length > 0 && (
                <section className="stat-card" aria-label="Your best blocks">
                  <h3>Your best blocks</h3>
                  <ul className="stat-rows">
                    {stats.mvpBlocks.map((b) => (
                      <li key={b.faceId}>
                        <div>
                          <span>{shortStreet(b.place.split(', ')[0])}</span>
                          <small>{b.times === 1 ? '1 stay' : `Average of ${b.times} stays`}</small>
                        </div>
                        <b>{fmtStay(b.score / b.times)}</b>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="hint small">
                Tickets you reported: {stats.tickets} in {stats.totalMoves} {stats.totalMoves === 1 ? 'move' : 'moves'}.
              </p>
            </>
          )}
        </>
      )}
    </main>
  )
}

/** Whether the parked car and history have loaded from IndexedDB. */
const onParkingLoaded = (cb: () => void) => useParking.persist.onFinishHydration(cb)
const useParkingLoaded = () => useSyncExternalStore(onParkingLoaded, () => useParking.persist.hasHydrated())

/**
 * The current time, ticking every `ms`, when the page comes back to the front, and when the saved spot has loaded, so
 * a stay doesn't show a minute behind.
 */
function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const id = setInterval(tick, ms)
    const shown = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', shown)
    const offLoaded = onParkingLoaded(tick)
    return () => {
      clearInterval(id)
      offLoaded()
      document.removeEventListener('visibilitychange', shown)
    }
  }, [ms])
  return now
}

/** This stay: how long the car has been parked, against how long the spot is good for. */
function StayCard({ car, now }: { car: ParkedCar; now: Date }) {
  const s = liveStay(car, now)
  const street = shortStreet(car.street ?? car.place.split(', ')[0])
  const pct = s.fraction == null ? 0 : Math.max(2, Math.round(s.fraction * 100))
  return (
    <section className="stat-card" aria-label="This stay">
      <p className="stat-street">{street}</p>
      <div>
        <p className="stat-big">{fmtStay(s.hours)}</p>
        <p className="hint">parked so far</p>
      </div>
      {s.totalHours != null && (
        <div
          className={`stat-meter${s.overdue ? ' over' : ''}`}
          role="img"
          aria-label={`${fmtStay(s.hours)} parked of ${fmtStay(s.totalHours)} good`}
        >
          <b style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="stat-meter-labels">
        <span>Parked {fmtPast(car.parkedAt, now)}</span>
        {car.deadline ? (
          <span className={s.overdue ? 'over' : undefined}>
            {s.overdue ? 'Move time was' : 'Good until'} {fmtWhen(car.deadline, now)}
          </span>
        ) : (
          <span>Good for 45+ days</span>
        )}
      </div>
      <dl className="stat-facts">
        <div>
          <dt>Walk home</dt>
          <dd>{Math.max(1, Math.round(car.walkMinutes))} min</dd>
        </div>
      </dl>
    </section>
  )
}

const MONTH = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long' })
const SHORT_DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })
const monthName = (m: Ym) => MONTH.format(nyInstant(m.year, m.month, 15))
/** 5.14 → "5.1 days", 1 → "1 day", 3 → "3 days". */
const fmtDays = (d: number) => {
  const v = Math.round(d * 10) / 10
  return v === 1 ? '1 day' : `${v} days`
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** This month: moves and days per spot, last month beside it when it has data, and a strip of the days. */
function MonthCard({ month, last }: { month: MonthSummary; last: MonthSummary }) {
  const name = monthName(month)
  const count = (k: DayMark) => month.days.filter((d) => d === k).length
  const parked = count('parked') + count('moved')
  const label =
    `${name} so far: parked ${plural(parked, 'day', 'days')}, moved ${plural(count('moved'), 'time', 'times')}` +
    (count('none') ? `, no spot saved ${plural(count('none'), 'day', 'days')}` : '')
  const n = month.days.length
  return (
    <section className="stat-card" aria-label={name}>
      <h3>{name}</h3>
      <div className="stat-pair">
        <div>
          <p className="stat-mid">{month.moves}</p>
          <p className="hint small">{month.moves === 1 ? 'move' : 'moves'}</p>
        </div>
        {month.daysPerSpot != null && (
          <div>
            <p className="stat-mid">{fmtDays(month.daysPerSpot)}</p>
            <p className="hint small">per spot on average</p>
          </div>
        )}
      </div>
      {last.hasData && (
        <p className="hint">
          {monthName(last)}:{' '}
          {last.moves === 0
            ? 'no moves.'
            : `${plural(last.moves, 'move', 'moves')}${last.daysPerSpot != null ? `, ${fmtDays(last.daysPerSpot)} per spot` : ''}.`}
        </p>
      )}
      <div>
        <div className="stat-strip" role="img" aria-label={label} style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
          {month.days.map((d, i) => (
            <i key={i} className={d} />
          ))}
        </div>
        <div className="stat-strip-axis" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }} aria-hidden>
          {[1, 8, 15, 22, n].map((d) => (
            <span key={d} style={{ gridColumn: d }}>
              {d}
            </span>
          ))}
        </div>
      </div>
      <div className="stat-key" aria-hidden>
        <span>
          <i className="parked" />
          Parked
        </span>
        <span>
          <i className="notch" />
          Moved
        </span>
        <span>
          <i className="none" />
          No spot saved
        </span>
      </div>
    </section>
  )
}

/** Personal records. Each one only grows or holds; rows appear once there's something to show. */
function RecordsCard({ rec, now }: { rec: Records; now: Date }) {
  const rows: { k: string; sub: string; v: string }[] = []
  if (rec.longestStay)
    rows.push({
      k: 'Longest stay',
      sub: `${shortStreet(rec.longestStay.place.split(', ')[0])}, until ${SHORT_DATE.format(rec.longestStay.leftAt)}`,
      v: fmtStay(rec.longestStay.hours),
    })
  if (rec.fewestMoves)
    rows.push({
      k: 'Fewest moves in a month',
      sub: `${monthName(rec.fewestMoves)}${rec.fewestMoves.year !== monthOf(now).year ? ` ${rec.fewestMoves.year}` : ''}`,
      v: `${rec.fewestMoves.moves}`,
    })
  if (rec.beforeSweep.of)
    rows.push({
      k: 'Moved before the sweep',
      sub: 'Since your first spot',
      v: `${rec.beforeSweep.before} of ${rec.beforeSweep.of}`,
    })
  if (!rows.length) return null
  return (
    <section className="stat-card" aria-label="Records">
      <h3>Records</h3>
      <ul className="stat-rows">
        {rows.map((r) => (
          <li key={r.k}>
            <div>
              <span>{r.k}</span>
              <small>{r.sub}</small>
            </div>
            <b>{r.v}</b>
          </li>
        ))}
      </ul>
    </section>
  )
}
