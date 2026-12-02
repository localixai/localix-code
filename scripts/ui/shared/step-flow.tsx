//! A segmented progress rail follows real step states, alongside a labeled list.
import React, { type ReactNode } from 'react'
import type { CustomStyle } from './style'

export type StepState = 'pending' | 'active' | 'done' | 'cancelled'

const look: Record<StepState, { fill: number; label: string }> = {
  pending: { fill: 0, label: 'Pending' },
  active: { fill: .4, label: 'In progress' },
  done: { fill: 1, label: 'Completed' },
  cancelled: { fill: 0, label: 'Cancelled' },
}

// A step's rail is filled as far as its state goes; the sheet reads it as `--step-fill`.
const fill = (value: number): CustomStyle => ({ '--step-fill': String(value) })

export function StepFlow({ steps, label, mark }: {
  steps: readonly { id: string; label: ReactNode; state: StepState }[]
  label: string
  mark: (state: StepState) => ReactNode
}) {
  return <>
    <div className="lx-step-progress" aria-hidden="true">
      {steps.map((step) => <div key={step.id}><span style={fill(look[step.state].fill)} /></div>)}
    </div>
    <ol className="lx-step-list" aria-label={label}>
      {steps.map((step) => <li key={step.id} data-state={step.state}
        aria-current={step.state === 'active' ? 'step' : undefined}>
        <span className="lx-step-mark" aria-hidden="true">{mark(step.state)}</span>
        <span className="lx-step-label"><span className="lx-screen-reader">{look[step.state].label}: </span>
          {step.label}</span>
      </li>)}
    </ol>
  </>
}
