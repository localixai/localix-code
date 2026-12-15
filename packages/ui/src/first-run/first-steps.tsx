/**
 * The first screen's steps on a phone: the choice, this phone's agents, the way to a computer, and
 * the install. Each is an entry of the page's history, so the step's back arrow and Android's
 * Back both step back (`history.back()`, the shell's Back steps the history too); a step opened
 * straight from a new chat with no machine still has the choice behind its Back. The install is
 * the last of them, which Back does not leave: its server goes on being set up. Each step slides
 * in from the side it was reached from (`way`).
 */
import { useEffect, useState } from 'react'

import { Icon } from '../icons/icon.tsx'

const FIRST_STEPS = ['start', 'phone', 'computer', 'install'] as const
export type FirstStep = (typeof FIRST_STEPS)[number]

/** Which way the last move went, for the step's slide. */
export type Way = 'on' | 'back'

/** The step a history entry holds; the choice for an entry of none. */
export function stepOfEntry(state: unknown): FirstStep {
  const step = (state as { setup?: unknown } | null)?.setup
  return FIRST_STEPS.find((each) => each === step) ?? 'start'
}

export function useFirstSteps(first: FirstStep): {
  readonly step: FirstStep
  readonly way: Way
  readonly go: (to: FirstStep) => void
} {
  const [at, setAt] = useState<{ step: FirstStep; way: Way }>({ step: first, way: 'on' })
  useEffect(() => {
    if (first === 'phone' || first === 'computer') {
      window.history.replaceState({ setup: 'start' }, '')
      window.history.pushState({ setup: first }, '')
    } else window.history.replaceState({ setup: first }, '')
    const popped = (event: PopStateEvent): void => {
      const step = stepOfEntry(event.state)
      setAt((now) => (now.step === 'install' ? now : { step, way: 'back' }))
    }
    window.addEventListener('popstate', popped)
    return () => window.removeEventListener('popstate', popped)
  }, [first])
  const go = (to: FirstStep): void => {
    window.history.pushState({ setup: to }, '')
    setAt({ step: to, way: 'on' })
  }
  return { ...at, go }
}

/** A step's top: the way back and its title, centred over the step. */
export function StepHead({ title }: { readonly title: string }) {
  return (
    <header className="lx-first-head">
      <button
        type="button"
        className="lx-first-back"
        aria-label="Back"
        onClick={() => window.history.back()}
      >
        <Icon name="chevron-left" size={24} />
      </button>
      <h1 className="lx-first-head-title">{title}</h1>
    </header>
  )
}
