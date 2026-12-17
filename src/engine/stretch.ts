import type { Rule } from './types.ts'

/** Rules in force at `atM` meters along a block-face. Rules without spans cover the whole face. */
export function rulesAt(rules: Rule[], atM: number): Rule[] {
  return rules.filter((r) => !r.spans || r.spans.some(([lo, hi]) => atM >= lo && atM <= hi))
}

export type Stretch = {
  fromM: number
  toM: number
  rules: Rule[]
  /** Rules that apply elsewhere on this face but not on this stretch. */
  avoided: Rule[]
}

const CORNER_M = 6

/**
 * The best stretch of a block-face at least `minM` long, cut wherever a partial rule starts or ends. `score` rates a
 * set of rules (higher is better); ties go to the longer stretch. With no partial rules, this is the whole face.
 */
export function bestStretch(rules: Rule[], lengthM: number, minM: number, score: (rules: Rule[]) => number): Stretch {
  const lo = CORNER_M
  const hi = Math.max(lo, lengthM - CORNER_M)
  const whole: Stretch = { fromM: lo, toM: hi, rules, avoided: [] }
  if (!rules.some((r) => r.spans)) return whole

  const cuts = new Set([lo, hi])
  for (const r of rules) for (const [a, b] of r.spans ?? []) for (const x of [a, b]) if (x > lo && x < hi) cuts.add(x)
  const points = [...cuts].sort((a, b) => a - b)

  // Adjacent intervals with the same rules form one stretch.
  const pieces: { fromM: number; toM: number; rules: Rule[] }[] = []
  for (let i = 1; i < points.length; i++) {
    const here = rulesAt(rules, (points[i - 1] + points[i]) / 2)
    const last = pieces.at(-1)
    if (last && last.rules.length === here.length && last.rules.every((r, j) => r === here[j])) last.toM = points[i]
    else pieces.push({ fromM: points[i - 1], toM: points[i], rules: here })
  }

  let best: Stretch | null = null
  let bestScore = -Infinity
  for (const p of pieces) {
    // A gap between partial rules with no rules at all is a gap in the sign data, not free parking.
    if (p.toM - p.fromM < minM || p.rules.length === 0) continue
    const s = score(p.rules)
    if (!best || s > bestScore || (s === bestScore && p.toM - p.fromM > best.toM - best.fromM)) {
      best = { ...p, avoided: rules.filter((r) => !p.rules.includes(r)) }
      bestScore = s
    }
  }
  return best ?? whole
}
