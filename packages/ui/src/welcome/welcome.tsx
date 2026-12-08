/**
 * The welcome: the same steps in every product, shown once after it first reached localixd.
 * Where the host offers an account, first a way to sign in, never asked for (`account.tsx`).
 * Then what this place does (its picture, a title, one sentence, three things to try), then the
 * four places Localix Code is in, this one marked and the others a link, for information only.
 * Skip at the top, the steps' marks and Back and Next at the foot, which stays at the thumb on a
 * phone; Escape skips and the arrow keys step. One column on a narrow panel, more room and the
 * cards side by side as the place grows (container queries in `welcome.css`).
 */
import type { FC, KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { useSlots } from '../slots.tsx'
import { Account } from './account.tsx'
import { Everywhere } from './everywhere.tsx'
import { ProductPicture } from './pictures.tsx'
import type { Product } from './products.ts'
import { productFace } from './products.ts'

/** Every step, in order; a host that offers no account has no `account` step. */
const STEPS = ['account', 'here', 'everywhere'] as const
type Step = (typeof STEPS)[number]
type PlaceStep = Exclude<Step, 'account'>

/** Which way the last move went, for the step's slide. */
type Way = 'on' | 'back'

function Here({ here }: { readonly here: Product }) {
  const step = productFace(here).here
  return (
    <>
      <ProductPicture product={here} live className="lx-welcome-hero" />
      <h1 id="lx-welcome-title" className="lx-welcome-title">
        {step.title}
      </h1>
      <p className="lx-welcome-lead">{step.lead}</p>
      <ul className="lx-welcome-points">
        {step.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </>
  )
}

/** Each place step's view, a registry over them (S5); the account step takes the host's sign-in. */
const VIEWS: { readonly [S in PlaceStep]: FC<{ readonly here: Product }> } = {
  here: Here,
  everywhere: Everywhere,
}

/** The steps' marks: one short line a step, the current one in the text's colour. */
function Marks({ steps, at }: { readonly steps: readonly Step[]; readonly at: number }) {
  return (
    <ol className="lx-welcome-marks" aria-label="Steps">
      {steps.map((step, index) => (
        <li
          key={step}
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

function PlaceView({ step, here }: { readonly step: PlaceStep; readonly here: Product }) {
  const View = VIEWS[step]
  return <View here={here} />
}

export function Welcome({ here, done }: { readonly here: Product; readonly done: () => void }) {
  const { signIn } = useSlots()
  const steps = STEPS.filter((each) => each !== 'account' || signIn !== undefined)
  const [at, setAt] = useState<{ index: number; way: Way }>({ index: 0, way: 'on' })
  const root = useRef<HTMLElement>(null)
  const step: Step = steps[at.index] ?? 'here'
  const last = at.index === steps.length - 1
  const go = (index: number): void =>
    setAt({
      index: Math.max(0, Math.min(steps.length - 1, index)),
      way: index > at.index ? 'on' : 'back',
    })
  // The welcome takes the keys from the first frame, so Escape and the arrows work at once.
  useEffect(() => root.current?.focus(), [])
  const keys = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') done()
    else if (event.key === 'ArrowRight' && !last) go(at.index + 1)
    else if (event.key === 'ArrowLeft' && at.index > 0) go(at.index - 1)
    else return
    event.preventDefault()
  }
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
          Skip
        </Button>
      </header>
      <div key={step} className="lx-welcome-body" data-way={at.way} data-step={step}>
        {step === 'account' && signIn !== undefined ? (
          <Account signIn={signIn} />
        ) : (
          <PlaceView step={step === 'account' ? 'here' : step} here={here} />
        )}
      </div>
      <footer className="lx-welcome-foot">
        <Marks steps={steps} at={at.index} />
        <div className="lx-welcome-moves">
          {at.index > 0 ? (
            <Button look="quiet" onClick={() => go(at.index - 1)}>
              Back
            </Button>
          ) : null}
          {/* On the account step the ways to sign in lead; going on without one stays quiet. */}
          {step === 'account' ? (
            <Button look="quiet" onClick={() => go(at.index + 1)}>
              Not now
            </Button>
          ) : (
            <Button look="theme" onClick={last ? done : () => go(at.index + 1)}>
              {last ? 'Start' : 'Next'}
            </Button>
          )}
        </div>
      </footer>
    </section>
  )
}
