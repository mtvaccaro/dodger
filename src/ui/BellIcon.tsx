/** Bell, crossed out when alerts are off. */
export function BellIcon({ off }: { off?: boolean }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" strokeLinejoin="round" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" strokeLinecap="round" />
      {off && <path d="M3 3l18 18" strokeLinecap="round" />}
    </svg>
  )
}
