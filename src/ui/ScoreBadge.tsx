import { band, fmtScore } from '../engine/grade.ts'
import { SCORE_COLOR } from './colors.ts'

/**
 * A block's score out of 10, one look everywhere (docs/design-system.md): the number on a pill in the score's color.
 * Read, never tapped. size="lg" where the score is the point (the drive's stop list).
 */
export function ScoreBadge({ score, size = 'md' }: { score: number; size?: 'md' | 'lg' }) {
  const text = fmtScore(score)
  return (
    <span
      className={`score-badge${size === 'lg' ? ' lg' : ''}`}
      style={{ background: SCORE_COLOR[band(score)] }}
      aria-label={`Score ${text} out of 10`}
      title="Spot score"
    >
      {text}
    </span>
  )
}
