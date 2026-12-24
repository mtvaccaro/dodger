import dIcon from './brand/d.svg'
import wordmark from './brand/wordmark.svg?raw'

/** The small mark: a black "d" on Dodger yellow (also the favicon). Use it below about 72px wide. */
export function Logo({ size = 30 }: { size?: number }) {
  return <img className="logo" src={dIcon} width={size} height={size} alt="" />
}

/**
 * The "dodger" wordmark, drawn in the current text color. The one place the app uses it, so a redrawn wordmark is a
 * swap of brand/wordmark.svg. Never set it as live text: its spacing and corners are custom.
 */
export function Wordmark() {
  return <span className="wordmark" role="img" aria-label="Dodger" dangerouslySetInnerHTML={{ __html: wordmark }} />
}
