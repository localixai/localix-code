/**
 * The ui's one progress bar: a thin line under the words of something being set up (an agent
 * being added, a server of the phone being installed), filled to the share done, or a short
 * stripe that moves while nothing is known yet and stands still under Reduce Motion
 * (`.lx-install-bar`, `agents.css`). `thick`, one of a flow's bars, one per step (`StepFlow`);
 * `stopped`, where a step stopped, its fill in the error colour.
 */

export function ProgressBar(props: {
  readonly share: number | null
  readonly label: string
  readonly thick?: boolean
  readonly stopped?: boolean
}) {
  const { share, label } = props
  const known = share !== null
  return (
    <span
      className="lx-install-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? Math.round(share * 100) : undefined}
      data-known={known ? '' : undefined}
      data-thick={props.thick ? '' : undefined}
      data-stopped={props.stopped ? '' : undefined}
    >
      <span
        className="lx-install-fill"
        // A share begun shows at least a sliver; none begun, nothing.
        style={
          known ? { transform: `scaleX(${share > 0 ? Math.max(share, 0.04) : 0})` } : undefined
        }
      />
    </span>
  )
}
