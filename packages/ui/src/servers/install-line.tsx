/**
 * An install's progress in one line, in the look of an agent being added: where it is, the step
 * that runs, the share done and the thin bar under it (`ProgressBar`: a quiet moving stripe while
 * nothing is known yet, still under Reduce Motion). A tap opens its steps as a flow draws them (the
 * flow's one step list, `Steps`, from `installSteps`): each on its row, the one under way on its
 * plate with what it does now, cut at its end (it changes many times a second, so nothing around
 * it moves), a done one's dot, and why a step failed, read whole. A failed install opens its
 * steps by itself.
 */
import type { PhoneJob, PhoneStepState } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { ProgressBar } from '../controls/progress-bar.tsx'
import { Steps } from '../controls/step-flow-parts.tsx'
import { Icon } from '../icons/icon.tsx'
import { installSteps } from './install-steps.ts'
import { lineOf } from './server-words.ts'

const MARKS: { readonly [S in PhoneStepState]: ReactNode } = {
  waiting: <span className="lx-plan-ring" />,
  running: <span className="lx-spinner" />,
  done: <Icon name="check" size={12} />,
  failed: <Icon name="cross" size={12} />,
}

function Mark({ state }: { readonly state: PhoneStepState }) {
  return (
    <span className="lx-plan-mark" data-state={state} aria-hidden="true">
      {MARKS[state]}
    </span>
  )
}

export function InstallLine(props: { readonly job: PhoneJob; readonly failed: boolean }) {
  const { job, failed } = props
  const [open, setOpen] = useState(failed)
  const line = lineOf(job, failed)
  return (
    <div className="lx-install">
      <button
        type="button"
        className="lx-install-line"
        aria-expanded={open}
        aria-label={`${line.title}, ${line.done} of ${line.total} steps done`}
        onClick={() => setOpen(!open)}
      >
        <span className="lx-install-head">
          <Mark state={line.state} />
          <span className="lx-install-text">
            <span className="lx-install-title">{line.title}</span>
            {/* Held while the step says nothing yet, so the line never changes its height. */}
            <span className="lx-install-said">{line.said ?? ' '}</span>
          </span>
          <span className="lx-install-end">{line.end}</span>
          <Icon name="chevron-down" size={14} className="lx-install-chevron" />
        </span>
        <ProgressBar share={failed ? job.share : job.share || null} label="Setting up the server" />
      </button>
      {open ? (
        <div className="lx-flow-well">
          <Steps steps={installSteps(job)} />
        </div>
      ) : null}
    </div>
  )
}
