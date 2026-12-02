//! The agent's plan uses the shared step rail; the agent alone advances it.
import React, { type ReactNode } from 'react'
import type { PlanEntry } from '@localix-ai/localixd-sdk'
import { StepFlow, type StepState } from '../shared/step-flow'
import { Icon } from './primitives'

const states: Readonly<Record<string, StepState | undefined>> = { pending: 'pending', in_progress: 'active', completed: 'done', cancelled: 'cancelled' }
const marks: Readonly<Record<StepState, ReactNode>> = {
  pending: <span className="ring" />, active: <span className="ring now" />,
  done: <Icon name="check" />, cancelled: <Icon name="cross" />,
}

export function Plan({ entries }: { entries: readonly PlanEntry[] }) {
  if (!entries.length) return null
  const done = entries.filter((entry) => states[entry.status] === 'done').length
  const steps = entries.map(({ status, content, priority }, index) => ({
    id: String(index), state: states[status] || 'pending',
    label: <>
      {priority === 'high' && <span className="plan-priority" title="High priority">
        <Icon name="send" /><span className="lx-screen-reader">High priority: </span>
      </span>}
      {content}
    </>,
  }))
  return <section className="plan" aria-label="Plan">
    <b>Plan · {done} of {entries.length}</b>
    <StepFlow steps={steps} label="Plan steps" mark={(state) => marks[state]} />
  </section>
}
