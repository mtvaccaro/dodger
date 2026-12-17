/** The Dodger mark, the same one the landing page uses (site/index.html, #dodger-mark). */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#fccc0a" />
      <circle cx="11" cy="11.5" r="3" fill="#000" />
      <path d="M10 25.5c0-6 12-5.5 12-13.5V8" fill="none" stroke="#000" strokeWidth="3.2" strokeLinecap="round" />
      <path
        d="M17.5 12l4.5-4.5 4.5 4.5"
        fill="none"
        stroke="#000"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
