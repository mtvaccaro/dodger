// Lists recent sign photos drivers sent from Save spot (api/sign-photo.js), newest first, each with its block from
// public/data/parkslope.json: the rules the app showed when the spot was saved, the rules in the dataset now, and a
// link to the photo that works for an hour. Compare the sign in the photo with both; a mismatch is a data fix, or a
// "This looks wrong" style task in the Backlog.
//
//   vercel env run -e production -- node scripts/review/sign-photos.mjs [--days 7] [--limit 50] [--json]
//   ... --save <dir>         also downloads each photo there
//   ... --delete <pathname>  deletes one photo and its record (signs/<faceId>/<side>/<id>.jpg), e.g. a test upload
//
// Reads the private Blob store `dodger-sign-photos` with BLOB_READ_WRITE_TOKEN, which `vercel env run` passes in from
// the project without writing it to a file. Prints no secrets.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { del, get, issueSignedToken, list, presignUrl } from '@vercel/blob'
import { fmtRule } from '../../src/ui/format.ts'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const days = Number(arg('days', 7))
const limit = Number(arg('limit', 50))
const saveDir = arg('save', null)
const toDelete = arg('delete', null)
const asJson = process.argv.includes('--json')

if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('BLOB_READ_WRITE_TOKEN is not set. Run this through `vercel env run -e production -- node …`.')
  process.exit(1)
}

if (toDelete) {
  if (!/^signs\/\d+[LR]\/[LR]\/[0-9a-f]+\.jpg$/.test(toDelete)) {
    console.error('Give the photo’s pathname, like signs/1234R/R/0123abcd.jpg')
    process.exit(1)
  }
  await del([toDelete, toDelete.replace(/\.jpg$/, '.json')])
  console.log(`Deleted ${toDelete} and its record.`)
  process.exit(0)
}

/** Every blob under signs/, following the cursor. */
async function all() {
  const out = []
  let cursor
  do {
    const page = await list({ prefix: 'signs/', cursor, limit: 1000 })
    out.push(...page.blobs)
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return out
}

const bytes = async (stream) => Buffer.concat(await Readable.fromWeb(stream).toArray())

const data = JSON.parse(readFileSync(new URL('../../public/data/parkslope.json', import.meta.url), 'utf8'))
// Unused segment numbers are null (scripts/build-data/stableIds.ts): make them holes, which forEach and map skip.
data.segments.forEach((s, i) => s === null && delete data.segments[i])
const faces = new Map(data.blockFaces.map((f) => [f.id, f]))
const since = Date.now() - days * 86_400_000

const blobs = await all()
const photos = blobs
  .filter((b) => b.pathname.endsWith('.jpg') && new Date(b.uploadedAt).getTime() >= since)
  .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())
  .slice(0, limit)

// One signed token for reading, good for an hour, makes a link per photo.
const token = photos.length
  ? await issueSignedToken({ pathname: '*', operations: ['get'], validUntil: Date.now() + 3600_000 })
  : null
if (saveDir) mkdirSync(saveDir, { recursive: true })

const rows = []
for (const p of photos) {
  const recordPath = p.pathname.replace(/\.jpg$/, '.json')
  const rec = await get(recordPath, { access: 'private' })
  const record = rec?.stream ? JSON.parse((await bytes(rec.stream)).toString('utf8')) : {}
  const [, faceId, side] = p.pathname.split('/')
  const f = faces.get(faceId)
  const { presignedUrl } = await presignUrl(token, { operation: 'get', pathname: p.pathname, access: 'private' })
  if (saveDir) {
    const img = await get(p.pathname, { access: 'private' })
    if (img?.stream) writeFileSync(join(saveDir, p.pathname.replace(/\//g, '_')), await bytes(img.stream))
  }
  rows.push({
    pathname: p.pathname,
    uploaded: new Date(p.uploadedAt).toISOString(),
    savedHour: record.savedHour ?? '',
    faceId,
    side,
    block: f ? `${f.name}, ${f.from} → ${f.to}` : '(not in the dataset)',
    shown: record.rule ?? '',
    now: f ? (f.rules.length ? f.rules.map(fmtRule).join('; ') : 'No rules on file') : '',
    disqualified: f?.disqualified ?? null,
    signCount: f?.signCount ?? null,
    kb: Math.round(p.size / 1024),
    url: presignedUrl,
  })
}

if (asJson) {
  console.log(JSON.stringify(rows, null, 2))
} else if (!rows.length) {
  console.log(`No sign photos in the last ${days} days.`)
} else {
  for (const r of rows) {
    console.log(`${r.uploaded}  ${r.faceId} (${r.side})  ${r.block}`)
    console.log(`  shown:   ${r.shown}`)
    if (r.now !== r.shown) console.log(`  dataset: ${r.now}${r.disqualified ? ` [${r.disqualified}]` : ''}`)
    console.log(`  signs on file: ${r.signCount ?? '?'}  ·  ${r.kb} KB  ·  saved ${r.savedHour}`)
    console.log(`  ${r.pathname}`)
    console.log(`  ${r.url}\n`)
  }
  console.log(`${rows.length} photo${rows.length === 1 ? '' : 's'} from the last ${days} days. Links work for an hour.`)
}
