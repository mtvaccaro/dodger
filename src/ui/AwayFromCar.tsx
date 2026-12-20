/** Walking pace, for the minutes to the car. */
const WALK_M_PER_MIN = 80

/** Start was tapped away from the car: the guide follows the phone, so ask before starting. */
export function AwayFromCar({ meters, onStart, onWait }: { meters: number; onStart: () => void; onWait: () => void }) {
  return (
    <div className="reveal-away" role="alert">
      <p>
        <b>You’re not at your car yet</b>
        It’s about a {Math.max(1, Math.round(meters / WALK_M_PER_MIN))}-minute walk away. Start once you’re there.
      </p>
      <div className="reveal-away-actions">
        <button className="ghost" onClick={onWait}>
          Not yet
        </button>
        <button className="primary" onClick={onStart}>
          Start anyway
        </button>
      </div>
    </div>
  )
}
