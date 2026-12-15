/**
 * The seal a flow ends on (`StepFlow`): a scalloped badge in the "ok" colour that turns in from a
 * tilt and lands a little past its size, its check drawing itself on it, and around it a ring of
 * short strokes and dots that burst out once and fade, so the moment a thing is done is seen.
 * Played once as it is drawn, by the sheet's keyframes (`step-flow.css`); under Reduce Motion it
 * stands drawn, with no burst.
 */

/** A scalloped seal's outline in a 100 by 100 box: a circle with `bumps` soft bumps. */
function sealPath(bumps = 9, depth = 0.085, radius = 42): string {
  const points = Array.from({ length: 181 }, (_, index) => {
    const turn = (index / 180) * Math.PI * 2
    const reach = radius * (1 + depth * Math.cos(bumps * turn))
    return `${(50 + Math.cos(turn) * reach).toFixed(2)} ${(50 + Math.sin(turn) * reach).toFixed(2)}`
  })
  return `M${points.join(' L')}Z`
}

const SEAL = sealPath()

/** The strokes of the burst, from 48 to 58 out of the middle of a 120 box. */
const STROKES = Array.from({ length: 8 }, (_, index) => {
  const angle = (index / 8) * Math.PI * 2 - Math.PI / 2 + 0.2
  return {
    x1: 60 + Math.cos(angle) * 48,
    y1: 60 + Math.sin(angle) * 48,
    x2: 60 + Math.cos(angle) * 58,
    y2: 60 + Math.sin(angle) * 58,
  }
})

/** The dots of the burst, between the strokes. */
const DOTS = Array.from({ length: 6 }, (_, index) => {
  const angle = (index / 6) * Math.PI * 2 + 0.5
  return { cx: 60 + Math.cos(angle) * 54, cy: 60 + Math.sin(angle) * 54 }
})

export function SuccessSeal() {
  return (
    <svg className="lx-seal" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      {STROKES.map((stroke, index) => (
        <line
          key={`stroke-${String(index)}`}
          className="lx-seal-spark"
          style={{ animationDelay: `${280 + index * 20}ms` }}
          pathLength={1}
          {...stroke}
        />
      ))}
      {DOTS.map((dot, index) => (
        <circle
          key={`dot-${String(index)}`}
          className="lx-seal-dot"
          style={{ animationDelay: `${300 + index * 30}ms` }}
          r={2.4}
          {...dot}
        />
      ))}
      <g className="lx-seal-badge">
        <path d={SEAL} transform="translate(10 10)" />
        <path className="lx-seal-tick" d="M44 61l11 11 22-23" pathLength={1} />
      </g>
    </svg>
  )
}
