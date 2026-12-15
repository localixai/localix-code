/**
 * A flow a person watches happen, step by step (`StepFlow`): another computer joining the account,
 * a server set up on the phone. A card: its title, a line under it that rolls as the flow moves
 * on, and at its end a disc saying where it stands (the thing's glyph while it waits, a turning
 * ring while a step runs, a check drawn on the "ok" colour once done, the warning glyph where it
 * stopped). Under them one bar per step, filling in the soft fill ease as its step goes, "Step 2
 * of 3", and the time since it began, each digit rolling. Then one body at a time, the old one
 * folding as the new opens (`Collapse`, the one owner of a changing height): what the person does
 * before anything can be seen (the line to run); the steps on their well, the one under way on a
 * raised plate that glides to the next, each state rolling at its row's end, a running step's own
 * words under it, and what the person does now under them (a code to type), its answers in the
 * foot's one row where the way out stands otherwise; and the end: the seal
 * landing with its burst, what was done, and the one button that goes on, pressing itself when its
 * ring runs out. Every step is a thing the host saw happen, never a timer's guess. Under Reduce
 * Motion each part stands drawn and nothing presses itself.
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'
import { Button } from './button.tsx'
import { ProgressBar } from './progress-bar.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { Collapse } from '../motion/collapse.tsx'
import { MOTION } from '../motion/transitions.ts'
import { RollingNumber } from '../motion/rolling-number.tsx'
import { RollingWords } from '../motion/rolling-words.tsx'
import {
  FlowClock,
  FlowFinish,
  lookOf,
  Steps,
  useKept,
  type FlowEnd,
  type FlowStep,
} from './step-flow-parts.tsx'

export type { FlowEnd, FlowStep, FlowStepState } from './step-flow-parts.tsx'

/** Where the whole flow stands. */
const FLOW_FACES = ['waiting', 'running', 'done', 'stopped'] as const
export type FlowFace = (typeof FLOW_FACES)[number]

/** What each face shows: the body, and the disc's glyph (none: the turning ring). */
const FACES: {
  readonly [F in FlowFace]: {
    readonly body: 'first' | 'steps' | 'end'
    readonly disc: (glyph: IconName) => ReactNode
  }
} = {
  waiting: { body: 'first', disc: (glyph) => <Icon name={glyph} size={16} /> },
  running: { body: 'steps', disc: () => <span className="lx-spinner lx-flow-disc-turn" /> },
  done: { body: 'end', disc: () => <DrawnTick /> },
  stopped: { body: 'steps', disc: () => <Icon name="warn" size={16} /> },
}

function DrawnTick() {
  return (
    <svg className="lx-flow-tick" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.5 8.4l2.8 2.8 6.2-6.4" pathLength={1} />
    </svg>
  )
}

export function flowFace(steps: readonly FlowStep[]): FlowFace {
  if (steps.some((step) => lookOf(step).stopped)) return 'stopped'
  if (steps.length > 0 && steps.every((step) => lookOf(step).done)) return 'done'
  return steps.some((step) => lookOf(step).begun) ? 'running' : 'waiting'
}

/** The step the flow is at, from 1: the first not done, or the last once all are. */
const stepAt = (steps: readonly FlowStep[]): number => {
  const at = steps.findIndex((step) => !lookOf(step).done)
  return at === -1 ? steps.length : at + 1
}

export interface StepFlowProps {
  readonly title: string
  /** The line under the title for each face of the flow. */
  readonly said: Readonly<Record<FlowFace, string>>
  /** The disc's glyph while the flow waits: what is being connected. */
  readonly glyph: IconName
  readonly steps: readonly FlowStep[]
  /** When the flow began and, once done or stopped, ended (ms since the epoch): its clock. */
  readonly began?: number
  readonly ended?: number
  /** What the person does before any step can be seen (the line to run on the other computer). */
  readonly first?: ReactNode
  /** What the person does while the steps run (a code to type), under them; none when nothing. */
  readonly now?: ReactNode
  /** The answers to what the flow asks now (Deny and Let In, Skip for Now and Retry): the foot's
   *  one row, in the way out's place, each a `Button`. */
  readonly acts?: ReactNode
  /** The way out before the end (Close, Skip for Now): a quiet button at the foot's end, where
   *  the flow asks nothing; it folds away as the end's own button comes. */
  readonly leave?: { readonly words: string; readonly press: () => void }
  readonly end: FlowEnd
}

function Disc({ face, glyph }: { readonly face: FlowFace; readonly glyph: IconName }) {
  const still = useReducedMotion() === true
  return (
    <span className="lx-flow-disc" data-face={face} aria-hidden="true">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={face}
          className="lx-flow-disc-face"
          initial={{ opacity: 0, scale: still ? 1 : 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: still ? 1 : 0.6 }}
          transition={still ? { duration: 0 } : MOTION.roll}
        >
          {FACES[face].disc(glyph)}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/** One bar per step, filled by its share, and the caption under them. */
function Progress(props: StepFlowProps & { readonly face: FlowFace }) {
  const { steps, began, ended } = props
  return (
    <div className="lx-flow-progress">
      <span className="lx-flow-bars">
        {steps.map((step) => (
          <ProgressBar
            key={step.id}
            share={lookOf(step).fill(step.share ?? 0)}
            label={step.label}
            thick
            stopped={lookOf(step).stopped}
          />
        ))}
      </span>
      <span className="lx-flow-caption" data-face={props.face}>
        <span className="lx-flow-caption-step">
          <span className="lx-flow-caption-dot" />
          Step <RollingNumber value={stepAt(steps)} /> of {steps.length}
        </span>
        {began === undefined ? null : (
          <FlowClock began={began} {...(ended === undefined ? {} : { ended })} />
        )}
      </span>
    </div>
  )
}

/** The foot's one row, every button on one line at the end: the answers to what the flow asks
 *  now, else its way out; it folds away as the end's own button comes. */
function Foot(props: {
  readonly acts: ReactNode
  readonly leave: StepFlowProps['leave']
  readonly open: boolean
}) {
  const { acts, leave } = props
  if (acts === undefined && leave === undefined) return null
  return (
    <Collapse open={props.open}>
      <div className="lx-flow-foot">
        {acts ??
          (leave ? (
            <Button look="quiet" onClick={leave.press}>
              {leave.words}
            </Button>
          ) : null)}
      </div>
    </Collapse>
  )
}

export function StepFlow(props: StepFlowProps) {
  const face = flowFace(props.steps)
  const body = props.first === undefined && face === 'waiting' ? 'steps' : FACES[face].body
  const now = useKept(props.now)
  return (
    <section className="lx-flow" data-face={face} aria-label={props.title}>
      <header className="lx-flow-head">
        <span className="lx-flow-heading">
          <h2 className="lx-flow-title">{props.title}</h2>
          <p className="lx-flow-said" role="status" aria-live="polite">
            <RollingWords>{props.said[face]}</RollingWords>
          </p>
        </span>
        <Disc face={face} glyph={props.glyph} />
      </header>
      {/* Before the host has said any step (an install not reported yet), the head alone. */}
      {props.steps.length > 0 ? <Progress {...props} face={face} /> : null}
      <Collapse open={body === 'first'} className="lx-flow-part">
        <div className="lx-flow-well">{props.first}</div>
      </Collapse>
      <Collapse open={body === 'steps' && props.steps.length > 0} className="lx-flow-part">
        <div className="lx-flow-well">
          <Steps steps={props.steps} />
        </div>
        <Collapse open={props.now !== undefined && props.now !== null}>{now}</Collapse>
      </Collapse>
      <Collapse open={body === 'end'} lazy className="lx-flow-part">
        <FlowFinish end={props.end} />
      </Collapse>
      <Foot acts={props.acts} leave={props.leave} open={body !== 'end'} />
    </section>
  )
}
