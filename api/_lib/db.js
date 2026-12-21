/**
 * Postgres (Neon, through the Vercel Marketplace) for accounts. Neon's HTTP driver: one HTTPS request per query,
 * nothing to pool, so it suits short-lived functions. Tables are in db/migrations/; apply them with `npm run db:migrate`.
 */
import { neon } from '@neondatabase/serverless'

const env = (k) => process.env[k]?.trim() || undefined

/** The database URL: Neon's integration sets DATABASE_URL (POSTGRES_URL on older installs). */
export const databaseUrl = () => env('DATABASE_URL') ?? env('POSTGRES_URL')

/** The env vars the database needs that aren't set. */
export function missingDbConfig() {
  return databaseUrl() ? [] : ['DATABASE_URL or POSTGRES_URL']
}

let _sql = null
/** The query function: sql`select … where id = ${id}` returns the rows; sql.transaction([...]) runs several at once. */
export const sql = () => (_sql ??= neon(databaseUrl()))

/** Split a migration file into statements, so the HTTP driver (one statement per query) can run them. */
export function statements(text) {
  return text
    .replace(/--.*$/gm, '')
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean)
}

/**
 * Apply the migrations not applied yet, in file-name order, each in its own transaction, and record them in
 * schema_migrations. Returns the names applied.
 * @param {ReturnType<typeof neon>} q @param {{ name: string, text: string }[]} files
 */
export async function migrate(q, files) {
  await q`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`
  const rows = /** @type {{ name: string }[]} */ (await q`select name from schema_migrations`)
  const done = new Set(rows.map((r) => r.name))
  const applied = []
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(f.name)) continue
    await q.transaction([
      ...statements(f.text).map((s) => q.query(s)),
      q`insert into schema_migrations (name) values (${f.name})`,
    ])
    applied.push(f.name)
  }
  return applied
}
