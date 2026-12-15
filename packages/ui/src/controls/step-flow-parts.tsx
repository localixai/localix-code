/**
 * The parts of a step flow (`step-flow.tsx`): what each state of a step draws, the steps on their
 * well with the plate under the one under way, the flow's clock, and its end. Each state of a step
 * is one entry of a registry, so nothing compares a state's name.
 */
import { useId, useRef, type ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'
import { ChosenMark } from '../motion/chosen-mark.tsx'
import { Collapse } from '../motion/collapse.tsx'
import { RollingNumber } from '../motion/rolling-number.tsx'
import { RollingWords } from '../motion/rolling-words.tsx'
import { useClock } from '../motion/use-clock.ts'
import { Button } from './button.tsx'
import { SuccessSeal } from './success-seal.tsx'

/** Where a step stands: not begun, under way, done, or stopped on a failure. */
const FLOW_STEP_STATES = ['queued', 'running', 'passed', 'failed'] as const
export type FlowStepState = (typeof FLOW_STEP_STATES)[number]

/** A plan's step state as a host reports it (the phone's install, the daemon making agents
 *  ready: waiting, running, done, failed), as a flow's: one table for every such plan. */
export const FROM_PLAN: {
  readonly [S in 'waiting' | 'running' | 'done' | 'failed']: FlowStepState
} = { waiting: 'queued', running: 'running', done: 'passed', failed: 'failed' }

/** One step, as the host saw it happen. */
export interface FlowStep {
  readonly id: string
  readonly label: string
  readonly state: FlowStepState
  /** Its share done, 0 to 1, where the host knows it (a download, packages unpacked). */
  readonly share?: number | null
  /** What it does now (one line, cut at its end), or why it stopped (read whole). */
  readonly detail?: string | null
}

/** The flow's end: what was done, and the one button that goes on by itself. */
export interface FlowEnd {
  readonly title: string
  readonly said: string
  readonly go: string
  /** Seconds before the button presses itself; it waits for its press under Reduce Motion. */
  readonly seconds: number
  readonly press: () => void
}

/** What each state draws: its words at the row's end, its bar's share, its mark, whether it is
 *  the one under way (the plate), begun, done, and whether its words are read whole. */
const STEP_LOOKS: {
  readonly [S in FlowStepState]: {
    readonly words: string
    readonly fill: (share: number) => number
    readonly mark: ReactNode
    readonly now: boolean
    readonly begun: boolean
    readonly done: boolean
    readonly stopped: boolean
  }
} = {
  queued: {
    words: 'Waiting',
    fill: () => 0,
    mark: null,
    now: false,
    begun: false,
    done: false,
    stopped: false,
  },
  running: {
    words: 'Working',
    fill: (share) => share,
    mark: <span className="lx-spinner" />,
    now: true,
    begun: true,
    done: false,
    stopped: false,
  },
  passed: {
    words: 'Done',
    fill: () => 1,
    mark: <span className="lx-flow-dot" />,
    now: false,
    begun: true,
    done: true,
    stopped: false,
  },
  failed: {
    words: 'Stopped',
    fill: (share) => share,
    mark: <Icon name="cross" size={12} />,
    now: true,
    begun: true,
    done: false,
    stopped: true,
  },
}

export const lookOf = (step: FlowStep) => STEP_LOOKS[step.state]

/** The last of `value` that was there: a part keeps its words while it folds away. */
export function useKept<T>(value: T | null | undefined): T | null {
  const kept = useRef<T | null>(null)
  if (value !== null && value !== undefined) kept.current = value
  return kept.current
}

/** A step's words at its row's end: its share as it rolls where known, else its state. */
function StepState({ step }: { readonly step: FlowStep }) {
  const look = lookOf(step)
  const share = step.share ?? null
  return (
    <span className="lx-flow-step-state">
      {look.mark}
      {look.now && !look.stopped && share !== null ? (
        <RollingNumber value={Math.round(share * 100)} suffix="%" />
      ) : (
        <RollingWords>{look.words}</RollingWords>
      )}
    </span>
  )
}

function StepRow({ step, plate }: { readonly step: FlowStep; readonly plate: string }) {
  const look = lookOf(step)
  const said = useKept(look.now ? step.detail : null)
  return (
    <li className="lx-flow-step" data-state={step.state}>
      {look.now ? <ChosenMark group={plate} className="lx-flow-plate" /> : null}
      <span className="lx-flow-step-head">
        <span className="lx-flow-step-label">{step.label}</span>
        <StepState step={step} />
      </span>
      <Collapse open={look.now && Boolean(step.detail)}>
        <span className="lx-flow-step-said">{said}</span>
      </Collapse>
    </li>
  )
}

/** The steps on their well, the one under way on a plate that glides to the next. */
export function Steps({ steps }: { readonly steps: readonly FlowStep[] }) {
  const plate = useId()
  return (
    <ol className="lx-flow-steps">
      {steps.map((step) => (
        <StepRow key={step.id} step={step} plate={plate} />
      ))}
    </ol>
  )
}

const two = (n: number) => String(n).padStart(2, '0')

/** The time since the flow began, each digit rolling; it stops where the flow ended. */
export function FlowClock(props: { readonly began: number; readonly ended?: number }) {
  const now = useClock(props.ended === undefined)
  const seconds = Math.max(0, Math.floor(((props.ended ?? now) - props.began) / 1000))
  const shown = `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`
  return (
    <span className="lx-flow-clock">
      {props.ended === undefined ? null : 'Done in '}
      {shown.split('').map((char, index) => (
        // The place is the digit's: each rolls only when its own changes.
        <RollingWords key={index}>{char}</RollingWords>
      ))}
    </span>
  )
}

/** The end: the seal, what was done, and the button that goes on. */
export function FlowFinish({ end }: { readonly end: FlowEnd }) {
  return (
    <div className="lx-flow-finish">
      <div className="lx-flow-well lx-flow-sealed">
        <SuccessSeal />
        <p className="lx-flow-sealed-title">{end.title}</p>
        <p className="lx-flow-sealed-said">{end.said}</p>
      </div>
      <Button
        look="ink"
        block
        trail="arrow-right"
        countdown={{ seconds: end.seconds, done: end.press }}
        onClick={end.press}
      >
        {end.go}
      </Button>
    </div>
  )
}
