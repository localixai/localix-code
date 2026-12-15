/**
 * A phone install's steps as the steps of a flow a person watches (`FlowStep`): the one mapping
 * from what the phone's install reports (its plan's step, its state, its share, what it does now,
 * why it stopped) to what `StepFlow` and the install line's opened steps draw, so the two never
 * say a step two ways. A server that runs with all it was given has every step done; one that
 * stopped before any step said so has its first step not done stopped, with the server's why.
 */
import type { PhoneJob } from '@localix-code/contracts'

import { FROM_PLAN, lookOf } from '../controls/step-flow-parts.tsx'
import type { FlowStep } from '../controls/step-flow.tsx'

export interface InstallState {
  /** The server runs with all it was given: every step done. */
  readonly finished?: boolean
  /** Why the install stopped, where the server says it stopped. */
  readonly stopped?: string | null
}

export function installSteps(job: PhoneJob, state: InstallState = {}): readonly FlowStep[] {
  const steps: FlowStep[] = job.steps.map((step) => ({
    id: `${step.step}:${step.agent ?? ''}`,
    label: step.label,
    state: state.finished === true ? 'passed' : FROM_PLAN[step.state],
    share: step.done,
    detail: step.why ?? step.detail,
  }))
  const why = state.stopped
  if (why === undefined || why === null || steps.some((step) => lookOf(step).stopped)) return steps
  const at = steps.findIndex((step) => !lookOf(step).done)
  return steps.map((step, index) =>
    index === Math.max(at, 0) ? { ...step, state: 'failed', detail: why } : step,
  )
}
