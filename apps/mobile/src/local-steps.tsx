/**
 * An install's progress in one line, in the look of an agent being added: where it is, the step
 * that runs, the share done and a thin bar filled by it (a quiet moving stripe while nothing is
 * known yet, still under Reduce Motion). A tap opens each step on a line of its own: a mark of
 * where it is, its name, and what it does now or why it failed.
 */
import { Check, ChevronDown, Circle, LoaderCircle, X } from 'lucide-react'
import type { ComponentType } from 'react'
import { useState } from 'react'

import type { Job, Step, StepState } from './local-wire.ts'
import { lineOf } from './local-status.ts'

/** The bar: filled to `share`, or the moving stripe while it is not known. */
export function ProgressBar(props: { readonly share: number | null; readonly label: string }) {
  const { share, label } = props
  const known = share !== null && share > 0
  return (
    <span
      className="lx-install-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? Math.round(share * 100) : undefined}
      data-known={known ? '' : undefined}
    >
      <span
        className="lx-install-fill"
        style={known ? { transform: `scaleX(${Math.max(share, 0.04)})` } : undefined}
      />
    </span>
  )
}

const MARKS: { readonly [S in StepState]: ComponentType<{ className?: string }> } = {
  waiting: Circle,
  running: LoaderCircle,
  done: Check,
  failed: X,
}

const MARK_LOOK: { readonly [S in StepState]: string } = {
  waiting: 'text-muted-foreground opacity-40 scale-[0.55]',
  running: 'text-foreground phone-spin',
  done: 'text-foreground',
  failed: 'text-[var(--lx-error)]',
}

function StepLine({ step }: { readonly step: Step }) {
  const Mark = MARKS[step.state]
  const said = step.why ?? step.detail
  return (
    <li className="phone-step" data-state={step.state}>
      <Mark className={`size-[18px] shrink-0 stroke-[1.75] ${MARK_LOOK[step.state]}`} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] [overflow-wrap:anywhere]">{step.label}</span>
        {said === null ? null : <span className="phone-step-said">{said}</span>}
      </span>
    </li>
  )
}

/**
 * The whole install in one line: where it is (a turning mark, a check, or a cross), the step that
 * runs or stopped it with what it does now or why, how far it is, and the bar under it. A tap
 * opens every step under the line; a failed install opens them itself.
 */
export function InstallSteps({ job, failed }: { readonly job: Job; readonly failed: boolean }) {
  const [open, setOpen] = useState(failed)
  const line = lineOf(job, failed)
  const Mark = MARKS[line.state]
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        className="phone-status"
        aria-expanded={open}
        aria-label={`${line.title}, ${line.done} of ${line.total} steps done`}
        onClick={() => setOpen(!open)}
      >
        <span className="phone-status-line">
          <Mark className={`size-[18px] shrink-0 stroke-[1.75] ${MARK_LOOK[line.state]}`} />
          <span className="flex min-w-0 flex-1 flex-col text-left">
            <span className="text-[15px] [overflow-wrap:anywhere]">{line.title}</span>
            {line.said === null ? null : <span className="phone-status-said">{line.said}</span>}
          </span>
          <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
            {line.end}
          </span>
          <ChevronDown className="phone-status-chevron size-4 shrink-0" aria-hidden />
        </span>
        <ProgressBar share={failed ? job.share : job.share || null} label="Setting up the server" />
      </button>
      {open ? (
        <ol className="m-0 flex list-none flex-col gap-3 p-0 px-1">
          {job.steps.map((step) => (
            <StepLine key={`${step.step}-${step.agent ?? ''}`} step={step} />
          ))}
        </ol>
      ) : null}
    </div>
  )
}
