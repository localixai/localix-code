/**
 * The ring a person watches while what they chose is brought in (`start-line.ts`), what it is for
 * in its middle (the agent's own mark): it fills to the share done, and once all is ready it closes and a small check lands on
 * its edge; while how much is not known, a quarter of it turns. The one picture of the wait and of its end, so the end is seen to be the end of that
 * wait. Under Reduce Motion it stands drawn.
 */
import type { ReactNode } from 'react'

export function StartRing(props: {
  /** How much is done, 0 to 1; null while that is not known, and the ring turns. */
  readonly share: number | null
  readonly label: string
  /** What it is all for, drawn in the ring's middle. */
  readonly children: ReactNode
  readonly stopped?: boolean
  readonly done?: boolean
  /** It is at work on what has no share to show (an install, a first start): what is filled stays
   *  where it is and breathes, so it is seen to go on, and goes on filling from there. */
  readonly waits?: boolean
}) {
  const { share, done } = props
  const known = done === true || share !== null
  const shown = done ? 1 : Math.min(share ?? 0.25, 1)
  return (
    <span
      className="lx-begin-ring"
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? Math.round(shown * 100) : undefined}
      data-turns={known || props.stopped ? undefined : ''}
      data-waits={props.waits && !done && !props.stopped ? '' : undefined}
      data-stopped={props.stopped ? '' : undefined}
      data-done={done ? '' : undefined}
    >
      <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <circle className="lx-begin-track" cx={60} cy={60} r={56} />
        <circle
          className="lx-begin-fill"
          cx={60}
          cy={60}
          r={56}
          pathLength={1}
          style={{ strokeDashoffset: 1 - shown }}
        />
      </svg>
      <span className="lx-begin-middle">{props.children}</span>
      {done ? (
        <svg className="lx-begin-check" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
          <circle cx={16} cy={16} r={16} />
          <path d="M10 16.5l4.2 4.2L22 12.5" pathLength={1} />
        </svg>
      ) : null}
    </span>
  )
}
