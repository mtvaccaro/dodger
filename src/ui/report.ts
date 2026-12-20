/** Where reports of wrong sign data go during the beta. */
export const SUPPORT_EMAIL = 'help@dodger.nyc'

/**
 * "This looks wrong": an email to support, filled in with the block (its label and id, never coordinates) so the
 * report can be matched to the data. The person adds what the sign actually says, ideally with a photo.
 */
export function reportUrl(place: string, faceId: string) {
  const subject = `Wrong sign: ${place}`
  const body = [
    `Block: ${place}`,
    `Block id: ${faceId}`,
    '',
    'What does the sign at the curb say? A photo helps.',
    '',
  ].join('\n')
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
