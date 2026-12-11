/**
 * The side panel while localixd does not answer, as the phone's first run: the picture, one
 * title, one sentence, and the one action that mends it at the foot. On a Mac that action is the
 * app's download, for a person who has never opened a terminal: once they open the app it puts
 * localixd in place for Chrome, and the command waits behind "Install with Terminal instead".
 * On Linux the command is the way, with how to open a terminal. On Windows, which localixd has no
 * release for yet, the panel says so and offers nothing to run. Chrome starts localixd itself,
 * so there is nothing more to type: the panel tries again whenever the person comes back to it
 * (it gains focus or shows again) and when they say they installed it, and opens the chat the
 * moment localixd answers. Before the first try settles it shows only the picture, and that
 * late, so a quick start never flashes a screen.
 */
import { Button, CopyCommand, ProductPicture } from '@localix-code/ui'
import { useEffect, useRef, useState } from 'react'

import type { Opened, Problem } from '../native/port.ts'
import { NativeProblem } from '../native/port.ts'
import type { SetupWords } from './words.ts'
import { APP, NPM, setupWords, terminalHow } from './words.ts'

export interface SetupProps {
  /** Starts localixd and settles once it said hello. */
  readonly open: () => Promise<Opened>
  /** localixd answered: the chat takes the panel. */
  readonly opened: (opened: Opened) => void
  /** The system Chrome runs on, as `navigator.userAgentData.platform` names it. */
  readonly platform: string
}

type State =
  | { readonly at: 'starting' }
  | {
      readonly at: 'problem'
      readonly problem: Problem
      readonly said: string
      readonly checking: boolean
      /** A try the person asked for failed: say so, so the button is not thought dead. */
      readonly still: boolean
    }

const problemOfError = (error: unknown): { problem: Problem; said: string } =>
  error instanceof NativeProblem
    ? { problem: error.problem, said: error.message }
    : { problem: 'ended', said: String(error) }

/** Tries localixd now and whenever the person comes back to the panel. */
function useAttempts({ open, opened }: SetupProps): {
  readonly state: State
  readonly check: () => void
} {
  const [state, setState] = useState<State>({ at: 'starting' })
  const busy = useRef(false)
  const attempt = (asked: boolean): void => {
    if (busy.current) return
    busy.current = true
    setState((now) => (now.at === 'problem' ? { ...now, checking: true, still: false } : now))
    open().then(
      (done) => opened(done),
      (error: unknown) => {
        busy.current = false
        setState({ at: 'problem', ...problemOfError(error), checking: false, still: asked })
      },
    )
  }
  useEffect(() => {
    attempt(false)
    const back = (): void => {
      if (document.visibilityState === 'visible') attempt(false)
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
    // The first try once; `attempt` reads only refs and setters.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { state, check: () => attempt(true) }
}

export function SetupScreen(props: SetupProps) {
  const { state, check } = useAttempts(props)
  if (state.at === 'starting')
    return (
      <main className="lx-app su-screen" data-at="starting">
        <div className="su-top">
          <ProductPicture product="chrome" size="hero" live />
          <p className="su-status">Starting Localix Code…</p>
        </div>
      </main>
    )
  const words = setupWords(state.problem, props.platform)
  return (
    <main className="lx-app su-screen">
      <div className="su-top">
        <ProductPicture product="chrome" size="hero" live />
        <h1 className="su-title">{words.title}</h1>
        <p className="su-lead">{words.lead}</p>
      </div>
      {words.way === 'app' ? (
        <AppWay state={state} check={check} words={words} platform={props.platform} />
      ) : words.way === 'command' ? (
        <CommandWay state={state} check={check} words={words} platform={props.platform} />
      ) : null}
    </main>
  )
}

interface WayProps {
  readonly state: Extract<State, { at: 'problem' }>
  readonly check: () => void
  readonly words: SetupWords
  readonly platform: string
}

/** The command, how to run it, npm one step away; the check at the foot. */
function CommandWay({ state, check, words, platform }: WayProps) {
  return (
    <>
      <section className="su-how" aria-label="What to do">
        <TerminalSteps words={words} platform={platform} npm={state.problem !== 'forbidden'} />
      </section>
      <div className="su-actions">
        <Button look="ink" block disabled={state.checking} onClick={check}>
          {state.checking ? 'Checking…' : 'Done'}
        </Button>
        <p className="su-status" role="status">
          {state.still
            ? 'Not there yet. Once the command finishes, press Done again.'
            : 'This panel connects by itself once it is done.'}
        </p>
        <WhatChromeSaid state={state} />
      </div>
    </>
  )
}

/** The app's download at the foot, what to do with it once pressed, the command behind a step. */
function AppWay({ state, check, words, platform }: WayProps) {
  const [fetched, setFetched] = useState(false)
  const download = (): void => {
    window.open(APP, '_blank', 'noopener')
    setFetched(true)
  }
  return (
    <div className="su-actions">
      <Button look="ink" block onClick={download}>
        Download Localix Code
      </Button>
      <Button look="quiet" block disabled={state.checking} onClick={check}>
        {state.checking ? 'Checking…' : 'I’ve installed it'}
      </Button>
      <p className="su-status" role="status">
        {state.still
          ? 'Not there yet. Open Localix Code once it is in Applications, then come back.'
          : fetched
            ? 'Open the download, drag Localix Code to Applications and open it. This panel connects by itself.'
            : 'For Macs with Apple silicon. This panel connects by itself once it is open.'}
      </p>
      <details className="su-more su-alt">
        <summary>Install with Terminal instead</summary>
        <div className="su-how">
          <TerminalSteps words={words} platform={platform} npm />
        </div>
      </details>
      <WhatChromeSaid state={state} />
    </div>
  )
}

function TerminalSteps({
  words,
  platform,
  npm,
}: {
  words: SetupWords
  platform: string
  npm: boolean
}) {
  return (
    <>
      <p className="su-text">{terminalHow(platform)}</p>
      <CopyCommand command={words.command} label="Copy the command" />
      {npm ? (
        <details className="su-more">
          <summary>Use npm instead</summary>
          <CopyCommand command={NPM} label="Copy the npm command" />
        </details>
      ) : null}
    </>
  )
}

/** Chrome's own words when localixd ended, for whoever is helping the person. */
function WhatChromeSaid({ state }: { state: WayProps['state'] }) {
  return state.problem === 'ended' ? (
    <details className="su-more su-said">
      <summary>What Chrome said</summary>
      <p>{state.said}</p>
    </details>
  ) : null
}
