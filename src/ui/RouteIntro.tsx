import { Flag, Route as RouteIcon, Spline } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { markRouteIntroSeen } from './routeIntroSeen.ts'
import { BRAND } from './colors.ts'

type Props = {
  /** Opened again from "How routes work" on a route card, rather than before the first route. */
  again?: boolean
  onDone: () => void
}

/** A full screen that says how a route works before the first one: best curbs first, so it zigzags, until you park. */
export function RouteIntro({ again, onDone }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus(), [])
  const done = () => {
    markRouteIntroSeen()
    onDone()
  }
  return createPortal(
    <div className="route-intro" role="dialog" aria-modal="true" aria-labelledby="route-intro-title">
      <div className="route-intro-body">
        <h1 id="route-intro-title">How your route works</h1>
        <div className="route-intro-art">
          <ExplainArt />
        </div>
        <ul className="route-intro-points">
          <li>
            <span className="route-intro-icon good">
              <RouteIcon size={20} />
            </span>
            <b>Best blocks first</b>
            <span>Ordered by how long each stays legal, so take the first open space you pass.</span>
          </li>
          <li>
            <span className="route-intro-icon">
              <Spline size={20} />
            </span>
            <b>Why it zigzags</b>
            <span>It goes block to block in that order, which is rarely the shortest way.</span>
          </li>
          <li>
            <span className="route-intro-icon">
              <Flag size={20} />
            </span>
            <b>It ends when you park</b>
            <span>Tap Parked here and Dodger saves the spot.</span>
          </li>
        </ul>
      </div>
      <button ref={button} className="primary big" onClick={done}>
        {again ? 'Back to my route' : 'Show my route'}
      </button>
    </div>,
    document.body,
  )
}

const G = BRAND.legal
const Y = BRAND.yellow
const R = BRAND.sweep
const D = '#2a2a2a'
/** Start bottom left, take the greens, then the yellow, and leave the reds. */
const PATH = 'M20 230 V90 H120 V160 H220 V20 H320 V90 H220'

/** A small grid with curbs colored by how long they stay legal, and a car driving the route past the green ones first. */
function ExplainArt() {
  const curb = (x: number, y: number, c: string) => (
    <line
      key={`${x},${y}`}
      x1={x}
      y1={y}
      x2={x + 80}
      y2={y}
      stroke={c}
      strokeWidth={5}
      strokeLinecap="round"
      // A sweep is dashed, so red never differs from green by hue alone.
      strokeDasharray={c === R ? '8 9' : undefined}
    />
  )
  const curbs: [number, number, string][] = [
    [30, 90, G],
    [130, 90, R],
    [230, 90, Y],
    [30, 160, Y],
    [130, 160, G],
    [230, 160, R],
    [30, 20, D],
    [130, 20, Y],
    [230, 20, G],
    [30, 230, R],
    [130, 230, D],
    [230, 230, D],
  ]
  return (
    <svg
      viewBox="0 0 340 250"
      role="img"
      aria-label="A route on a small street grid passes the green blocks first, then a yellow one, and skips the red ones"
    >
      {[0, 1, 2, 3].map((i) => (
        <line key={`v${i}`} x1={20 + i * 100} y1={10} x2={20 + i * 100} y2={240} stroke="#1d1d1d" strokeWidth={12} />
      ))}
      {[0, 1, 2, 3].map((j) => (
        <line key={`h${j}`} x1={10} y1={20 + j * 70} x2={330} y2={20 + j * 70} stroke="#1d1d1d" strokeWidth={12} />
      ))}
      {curbs.map(([x, y, c]) => curb(x, y, c))}
      <path className="route-intro-line" d={PATH} />
      <circle className="route-intro-car" r={8} style={{ offsetPath: `path('${PATH}')` }} />
      <g className="route-intro-labels">
        <text x={34} y={82} fill={G}>
          6 days
        </text>
        <text x={134} y={152} fill={G}>
          5 days
        </text>
        <text x={234} y={12} fill={G}>
          5 days
        </text>
        <text x={234} y={82} fill={Y}>
          2 days
        </text>
        <text x={134} y={82} fill={R}>
          8 hours
        </text>
      </g>
    </svg>
  )
}
