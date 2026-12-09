/**
 * The phone's first screen. Where the app can run a server: the picture and one sentence, Set up
 * on this phone at the thumb, and a quiet way to a localixd that already runs on the phone; each
 * leads to a step of its own with a back arrow, and Android's Back steps back too (each step is
 * an entry of the page's history). Elsewhere, the form alone: where localixd is (its loopback
 * port), the token that names this phone's device, and the folder new chats start in. What is
 * typed is checked as it is sent (`parseSettings`), kept on the phone, and handed to the page,
 * which then shows the chat. Drawn with the ui's own field and button looks, on its tokens.
 */
import { ProductPicture } from '@localix-code/ui'
import { ChevronLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import type { Local } from './local.ts'
import { LocalNew } from './local-new.tsx'
import type { AgentKey } from './local-wire.ts'
import { oneOf } from './local-wire.ts'
import { SetupForm } from './setup-form.tsx'
import type { SetupProps } from './setup-form.tsx'
import { InstallStep } from './setup-install.tsx'
import { keepLater, takePlace } from './setup-later.ts'
import { WhereChoice } from './where-choice.tsx'

const STEPS = ['start', 'phone', 'form', 'install'] as const
type Step = (typeof STEPS)[number]

/** Which way the last move went, for the step's slide. */
type Way = 'on' | 'back'

/**
 * The first screen's steps, each an entry of the page's history so Back steps back; the install
 * is the last of them, which Back does not leave (its server goes on being set up).
 */
function useSteps(first: Step): {
  readonly step: Step
  readonly way: Way
  readonly go: (to: Step) => void
} {
  const [at, setAt] = useState<{ step: Step; way: Way }>({ step: first, way: 'on' })
  useEffect(() => {
    // A step opened straight from the chat with no server still has the choice behind its Back.
    if (first === 'phone' || first === 'form') {
      window.history.replaceState({ setup: 'start' }, '')
      window.history.pushState({ setup: first }, '')
    } else window.history.replaceState({ setup: first }, '')
    const popped = (event: PopStateEvent): void => {
      const step = oneOf(STEPS, (event.state as { setup?: unknown } | null)?.setup) ?? 'start'
      setAt((now) => (now.step === 'install' ? now : { step, way: 'back' }))
    }
    window.addEventListener('popstate', popped)
    return () => window.removeEventListener('popstate', popped)
  }, [first])
  const go = (to: Step): void => {
    window.history.pushState({ setup: to }, '')
    setAt({ step: to, way: 'on' })
  }
  return { ...at, go }
}

/** A step's top: the way back and its title. */
function StepHead({ title }: { readonly title: string }) {
  return (
    <header className="setup-head">
      <button
        type="button"
        className="setup-back"
        aria-label="Back"
        onClick={() => window.history.back()}
      >
        <ChevronLeft className="size-6" />
      </button>
      <h1 className="setup-head-title">{title}</h1>
    </header>
  )
}

function Start(props: {
  readonly go: (to: Step) => void
  readonly skip?: (() => void) | undefined
}) {
  const { go, skip } = props
  return (
    <>
      <div className="setup-top">
        <ProductPicture product="mobile" size="hero" live />
        <h1 className="phone-title setup-title">Localix Code</h1>
        <p className="phone-lead">Where should your agents run?</p>
      </div>
      <div className="setup-actions">
        <WhereChoice phone={() => go('phone')} computer={() => go('form')} />
        {skip === undefined ? null : (
          <button type="button" className="setup-other" onClick={skip}>
            Skip for now
          </button>
        )}
      </div>
    </>
  )
}

/** Skip opens the app with no server: it says so, and offers the choice again. */
function skipSetup(): void {
  keepLater(localStorage)
  location.reload()
}

/** The first screen of an app that can run a server: this phone first, the form behind a tap. */
function FirstScreen(props: SetupProps & { readonly local: Local }) {
  const { local, createLocal, openLocal } = props
  // A server already here was being set up when the app last closed: its install goes on.
  const [setting, setSetting] = useState(() => local.snapshot().servers[0]?.id ?? null)
  const [first] = useState<Step>(() =>
    setting !== null ? 'install' : (takePlace(localStorage) ?? 'start'),
  )
  const { step, way, go } = useSteps(first)
  const create = async (agents: readonly AgentKey[]): Promise<void> => {
    if (createLocal === undefined) return
    setSetting(await createLocal(agents))
    go('install')
  }
  const shown: { readonly [S in Step]: () => ReactNode } = {
    start: () => <Start go={go} skip={skipSetup} />,
    phone: () => (
      <>
        <StepHead title="On this phone" />
        <LocalNew local={local} base act="Set up" done={create} />
      </>
    ),
    form: () => (
      <>
        <StepHead title="Enter the details" />
        <SetupForm {...props} local={null} stepped />
      </>
    ),
    install: () =>
      setting === null ? null : (
        <InstallStep local={local} id={setting} ready={openLocal ?? (() => undefined)} />
      ),
  }
  return (
    <div className="phone-setup">
      <div key={step} className="setup-step" data-way={way}>
        {shown[step]()}
      </div>
    </div>
  )
}

export function Setup(props: SetupProps) {
  if (props.local && props.inSheet !== true) return <FirstScreen {...props} local={props.local} />
  return <SetupForm {...props} />
}
