/**
 * The frame every set of first steps stands in, on every host: Skip at the top, one step in the middle, how far along it is and
 * Back and the way on at the foot, which stays at the thumb on a phone. The step names its way on, since a press there may do
 * something (a download begun); Escape leaves and the arrow keys step. One column on a narrow panel, more room as the place
 * grows (container queries in `welcome.css`).
 */
import type { KeyboardEvent, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { stepsStand } from './steps-open.ts'

export interface FrameStep {
  readonly id: string
  readonly view: ReactNode
  /** The way on, where it is more than Next. */
  readonly on?: {
    readonly label?: string
    readonly off?: boolean
    /** Done as the person goes on. */
    readonly act?: () => void
    /** How many steps are gone past; none, one. */
    readonly by?: number
    /** The step has a primary act of its own, and going on is the quieter of the two. */
    readonly quiet?: boolean
  }
  /** The step stays under the press: what it began is seen there. */
  readonly stays?: boolean
}

/** Which way the last move went, for the step's slide. */
type Way = 'on' | 'back'

/** The steps' marks: one short line a step, the current one in the text's colour. */
function Marks({ steps, at }: { readonly steps: readonly FrameStep[]; readonly at: number }) {
  return (
    <ol className="lx-welcome-marks" aria-label="Steps">
      {steps.map(({ id }, index) => (
        <li
          key={id}
          className="lx-welcome-mark"
          aria-current={index === at ? 'step' : undefined}
          aria-label={`Step ${index + 1} of ${steps.length}`}
        >
          <span className="lx-sr">{index + 1}</span>
        </li>
      ))}
    </ol>
  )
}

export interface StepsFrameProps {
  readonly steps: readonly FrameStep[]
  readonly done: () => void
  /** What leaving in the middle is called. */
  readonly leave: string
  /** What the last step's way on is called. */
  readonly end: string
  /** The step it opens on; none, the first. */
  readonly from?: number
}

/** The step the person is at, by its name: others may go from before it, as the computer is lost for a moment. Where it goes
 *  itself, one that is there stands in its place. */
function useAt(steps: readonly FrameStep[], from: number) {
  const [was, setWas] = useState<{ id: string | undefined; index: number; way: Way }>({
    id: steps[from]?.id,
    index: from,
    way: 'on',
  })
  const found = steps.findIndex(({ id }) => id === was.id)
  const index = found === -1 ? Math.min(was.index, steps.length - 1) : found
  const go = (to: number): void => {
    const next = Math.max(0, Math.min(steps.length - 1, to))
    setWas({ id: steps[next]?.id, index: next, way: to > index ? 'on' : 'back' })
  }
  return { index, way: was.way, go }
}

const KEYS: Readonly<Record<string, Way | 'done'>> = {
  Escape: 'done',
  ArrowLeft: 'back',
  ArrowRight: 'on',
  Enter: 'on',
}

const isIn = (target: EventTarget, what: string): boolean =>
  target instanceof Element && target.closest(what) !== null

/** Whether that key is the way on. One that does something, as a download, is pressed and never run into, and a button has Return. */
function leadsOn({ key, target }: KeyboardEvent, on: FrameStep['on'], last: boolean): boolean {
  if (on?.act !== undefined) return false
  return key === 'ArrowRight' ? !last : on?.quiet !== true && !isIn(target, 'button, a')
}

/** What a key does in the steps; null, it is another's: a field and a set of choices have the keys they use. */
function actOf(event: KeyboardEvent, on: FrameStep['on'], last: boolean) {
  const act = KEYS[event.key]
  if (act === undefined || event.defaultPrevented || isIn(event.target, 'input')) return null
  return act !== 'on' || leadsOn(event, on, last) ? act : null
}

export function StepsFrame(props: StepsFrameProps) {
  const { steps, done } = props
  const { go, ...at } = useAt(steps, props.from ?? 0)
  const root = useRef<HTMLElement>(null)
  const step = steps[at.index]
  const last = at.index >= steps.length - 1
  const goOn = (): void => {
    if (step === undefined || step.on?.off === true) return
    step.on?.act?.()
    if (step.stays === true) return
    if (last) done()
    else go(at.index + (step.on?.by ?? 1))
  }
  useEffect(stepsStand, [])
  // The steps take the keys from the first frame, so Escape and the arrows work at once.
  useEffect(() => root.current?.focus({ preventScroll: true }), [])
  const keys = (event: KeyboardEvent): void => {
    const act = actOf(event, step?.on, last)
    if (act === null) return
    if (act === 'on') goOn()
    else if (act === 'back') go(at.index - 1)
    else done()
    event.preventDefault()
  }
  if (step === undefined) return null
  return (
    <section
      ref={root}
      className="lx-welcome"
      aria-labelledby="lx-welcome-title"
      tabIndex={-1}
      onKeyDown={keys}
    >
      <header className="lx-welcome-top">
        <Button look="quiet" onClick={done}>
          {props.leave}
        </Button>
      </header>
      <div key={step.id} className="lx-welcome-body" data-way={at.way} data-step={step.id}>
        {step.view}
      </div>
      <footer className="lx-welcome-foot">
        <Marks steps={steps} at={at.index} />
        <div className="lx-welcome-moves">
          {at.index > 0 ? (
            <Button look="quiet" onClick={() => go(at.index - 1)}>
              Back
            </Button>
          ) : null}
          <Button
            look={step.on?.quiet === true ? 'quiet' : 'ink'}
            disabled={step.on?.off === true}
            onClick={goOn}
          >
            {step.on?.label ?? (last ? props.end : 'Next')}
          </Button>
        </div>
      </footer>
    </section>
  )
}

/** A step's title and its one sentence. */
export const StepWords = (props: { readonly title: string; readonly lead: string }) => (
  <>
    <h1 id="lx-welcome-title" className="lx-welcome-title">
      {props.title}
    </h1>
    <p className="lx-welcome-lead">{props.lead}</p>
  </>
)
