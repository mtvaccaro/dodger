// Apply db/migrations/*.sql to the database in DATABASE_URL (or POSTGRES_URL). Safe to run again: applied files are
// skipped. Run with the env pulled from Vercel, for example:
//   vercel env pull .env.local && node --env-file=.env.local scripts/db/migrate.mjs
import { readdirSync, readFileSync } from 'node:fs'
import { databaseUrl, migrate, sql } from '../../api/_lib/db.js'

if (!databaseUrl()) {
  console.error('Set DATABASE_URL (or POSTGRES_URL) first.')
  process.exit(1)
}
const dir = new URL('../../db/migrations/', import.meta.url)
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .map((name) => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }))
const applied = await migrate(sql(), files)
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Up to date')
