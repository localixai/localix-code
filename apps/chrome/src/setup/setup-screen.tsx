/**
 * The side panel while localixd does not answer, as the phone's first run: the picture, one
 * title, one sentence and the one command that mends it, ready to copy, with how to open a
 * terminal; the action at the foot. Chrome starts localixd itself, so there is nothing to type:
 * the panel tries again whenever the person comes back to it (it gains focus or shows again)
 * and when they press Done, and opens the chat the moment localixd answers. Before the first try
 * settles it shows only the picture, and that late, so a quick start never flashes a screen.
 */
import { ProductPicture } from '@localix-code/ui'
import { useEffect, useRef, useState } from 'react'

import type { Opened, Problem } from '../native/port.ts'
import { NativeProblem } from '../native/port.ts'
import { Command } from './command.tsx'
import { NPM, setupWords, terminalHow } from './words.ts'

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
      <main className="su-screen" data-at="starting">
        <div className="su-top">
          <ProductPicture product="chrome" live className="su-hero" />
          <p className="su-status">Starting Localix Code…</p>
        </div>
      </main>
    )
  const words = setupWords(state.problem)
  return (
    <main className="su-screen">
      <div className="su-top">
        <ProductPicture product="chrome" live className="su-hero" />
        <h1 className="su-title">{words.title}</h1>
        <p className="su-lead">{words.lead}</p>
      </div>
      <section className="su-how" aria-label="What to do">
        <p className="su-text">{terminalHow(props.platform)}</p>
        <Command text={words.command} what="the command" />
        {state.problem === 'forbidden' ? null : (
          <details className="su-more">
            <summary>Use npm instead</summary>
            <Command text={NPM} what="the npm command" />
          </details>
        )}
      </section>
      <div className="su-actions">
        <button type="button" className="su-primary" disabled={state.checking} onClick={check}>
          {state.checking ? 'Checking…' : 'Done'}
        </button>
        <p className="su-status" role="status">
          {state.still
            ? 'Not there yet. Once the command finishes, press Done again.'
            : 'This panel connects by itself once it is done.'}
        </p>
        {state.problem === 'ended' ? (
          <details className="su-more su-said">
            <summary>What Chrome said</summary>
            <p>{state.said}</p>
          </details>
        ) : null}
      </div>
    </main>
  )
}
