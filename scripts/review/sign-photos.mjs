// Lists recent sign photos drivers sent from Save spot (api/sign-photo.js), newest first, each with its block from
// public/data/parkslope.json: the rules the app showed when the spot was saved, the rules in the dataset now, and a
// link to the photo that works for an hour. Compare the sign in the photo with both; a mismatch is a data fix, or a
// "This looks wrong" style task in the Backlog.
//
//   node scripts/review/sign-photos.mjs [--days 7] [--limit 50] [--json]
//
// Needs the bucket's env vars in your shell: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3,
// AWS_REGION and SIGN_PHOTOS_BUCKET. The key only needs read access. Prints no secrets.
import { readFileSync } from 'node:fs'
import { headObject, listObjects, missingS3Config, presignGet } from '../../api/_lib/s3.js'
import { fmtRule } from '../../src/ui/format.ts'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const days = Number(arg('days', 7))
const limit = Number(arg('limit', 50))
const asJson = process.argv.includes('--json')

const missing = missingS3Config()
if (missing.length) {
  console.error(`Set these first: ${missing.join(', ')}`)
  process.exit(1)
}

const data = JSON.parse(readFileSync(new URL('../../public/data/parkslope.json', import.meta.url), 'utf8'))
const faces = new Map(data.blockFaces.map((f) => [f.id, f]))
const since = Date.now() - days * 86_400_000

const objects = (await listObjects('signs/', 10_000))
  .filter((o) => Date.parse(o.modified) >= since)
  .sort((a, b) => Date.parse(b.modified) - Date.parse(a.modified))
  .slice(0, limit)

const rows = []
for (const o of objects) {
  const meta = (await headObject(o.key)) ?? {}
  const [, faceId, side] = o.key.split('/')
  const f = faces.get(faceId)
  rows.push({
    uploaded: o.modified,
    savedHour: meta['saved-hour'] ?? '',
    faceId,
    side,
    block: f ? `${f.name}, ${f.from} → ${f.to}` : '(not in the dataset)',
    shown: meta.rule ?? '',
    now: f ? (f.rules.length ? f.rules.map(fmtRule).join('; ') : 'No rules on file') : '',
    disqualified: f?.disqualified ?? null,
    signCount: f?.signCount ?? null,
    kb: Math.round(o.size / 1024),
    url: presignGet(o.key, 3600),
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
    console.log(`  ${r.url}\n`)
  }
  console.log(`${rows.length} photo${rows.length === 1 ? '' : 's'} from the last ${days} days. Links work for an hour.`)
}
