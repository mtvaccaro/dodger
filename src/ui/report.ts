/** What can be wrong with a block's data. The server accepts only these. */
export const REPORT_REASONS = [
  'The sign says something else',
  'Wrong sweep time',
  'Wrong block or side',
  'Something else',
] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

/**
 * "This looks wrong": sends the block (its name and id, never coordinates), the reason and an optional note to Dodger.
 * Resolves true when the server took it.
 */
export async function sendReport(r: { place: string; faceId: string; reason: ReportReason; note: string }) {
  try {
    const res = await fetch('/api/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(r),
    })
    return res.ok
  } catch {
    return false
  }
}
