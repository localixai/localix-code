//! A segmented progress rail follows real step states, alongside a labeled list.
import React, { type CSSProperties, type ReactNode } from 'react'

export type StepState = 'pending' | 'active' | 'done' | 'cancelled'

const look: Record<StepState, { fill: number; label: string }> = {
  pending: { fill: 0, label: 'Pending' },
  active: { fill: .4, label: 'In progress' },
  done: { fill: 1, label: 'Completed' },
  cancelled: { fill: 0, label: 'Cancelled' },
}

export function StepFlow({ steps, label, mark }: {
  steps: readonly { id: string; label: ReactNode; state: StepState }[]
  label: string
  mark: (state: StepState) => ReactNode
}) {
  return <>
    <div className="lx-step-progress" aria-hidden="true">
      {steps.map((step) => <div key={step.id}><span style={{ '--step-fill': look[step.state].fill } as CSSProperties} /></div>)}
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

export const stepFlowStyles = `
.lx-step-progress{display:flex;gap:5px;margin:8px 0}
.lx-step-progress>div{flex:1;min-width:0;height:3px;border-radius:var(--r-pill);overflow:hidden;background:var(--ov-3)}
.lx-step-progress span{display:block;height:100%;transform:scaleX(var(--step-fill));transform-origin:left;
  background:var(--ink-2);transition:transform 240ms var(--soft,var(--ease))}
.lx-step-list{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.lx-step-list>li{display:flex;gap:8px;align-items:flex-start;padding:3px 6px;border-radius:var(--r-2)}
.lx-step-list>li[data-state=active]{background:var(--ov-2);font-weight:500}
.lx-step-list>li:is([data-state=done],[data-state=cancelled]) .lx-step-label{color:var(--ink-2);text-decoration:line-through}
.lx-step-label{min-width:0;overflow-wrap:anywhere}
.lx-step-mark{flex:none;display:grid;place-items:center;width:16px;height:18px;color:var(--ink-2)}
.lx-step-mark svg{width:13px;height:13px}
.lx-step-mark .ring{width:8px;height:8px}
.lx-screen-reader{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.lx-step-progress span{transition:none}}
`
