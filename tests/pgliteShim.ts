import type { PGlite } from '@electric-sql/pglite'

/** A node-postgres-style Pool over PGlite, enough for Kysely's PostgresDialect (Better Auth's database). */
export function pglitePool(pg: PGlite) {
  const query = async (text: string, params: unknown[] = []) => {
    const r = await pg.query(text, params)
    const command = text.trim().split(/\s+/)[0].toUpperCase()
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length, command }
  }
  // One connection, one caller at a time, so a transaction's statements aren't interleaved with another's.
  let tail: Promise<unknown> = Promise.resolve()
  return {
    query,
    on() {},
    async end() {},
    async connect() {
      let release!: () => void
      const mine = new Promise<void>((r) => (release = r))
      const prev = tail
      tail = prev.then(() => mine)
      await prev
      return { query, release }
    },
  }
}
