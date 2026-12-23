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
 * late, so a quick start never flashes a screen. It is the product's first screen (`FirstLook`,
 * the phone's and the gate's), with Chrome's picture and its own title: no look of its own.
 */
import {
  Button,
  CopyCommand,
  FirstHint,
  FirstHow,
  FirstLook,
  FirstMore,
  FirstPage,
  FirstStarting,
} from '@localix-code/ui'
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
      <FirstPage at="starting">
        <FirstStarting product="chrome" words="Starting Localix Code…" />
      </FirstPage>
    )
  const words = setupWords(state.problem, props.platform)
  return (
    <FirstPage>
      <FirstLook product="chrome" title={words.title} lead={words.lead}>
        {words.way === 'app' ? (
          <AppWay state={state} check={check} words={words} platform={props.platform} />
        ) : words.way === 'command' ? (
          <CommandWay state={state} check={check} words={words} platform={props.platform} />
        ) : null}
      </FirstLook>
    </FirstPage>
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
      <FirstHow label="What to do">
        <TerminalSteps words={words} platform={platform} npm={state.problem !== 'forbidden'} />
      </FirstHow>
      <Button look="ink" block disabled={state.checking} onClick={check}>
        {state.checking ? 'Checking…' : 'Done'}
      </Button>
      <FirstHint status>
        {state.still
          ? 'Not there yet. Once the command finishes, press Done again.'
          : 'This panel connects by itself once it is done.'}
      </FirstHint>
      <WhatChromeSaid state={state} />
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
    <>
      <Button look="ink" block onClick={download}>
        Download Localix Code
      </Button>
      <Button look="quiet" block disabled={state.checking} onClick={check}>
        {state.checking ? 'Checking…' : 'I’ve Installed It'}
      </Button>
      <FirstHint status>
        {state.still
          ? 'Not there yet. Open Localix Code once it is in Applications, then come back.'
          : fetched
            ? 'Open the download, drag Localix Code to Applications and open it. This panel connects by itself.'
            : 'For Macs with Apple silicon. This panel connects by itself once it is open.'}
      </FirstHint>
      <FirstMore summary="Install with Terminal instead">
        <FirstHow>
          <TerminalSteps words={words} platform={platform} npm />
        </FirstHow>
      </FirstMore>
      <WhatChromeSaid state={state} />
    </>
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
      <FirstHint>{terminalHow(platform)}</FirstHint>
      <CopyCommand command={words.command} label="Copy the command" />
      {npm ? (
        <FirstMore summary="Use npm instead">
          <CopyCommand command={NPM} label="Copy the npm command" />
        </FirstMore>
      ) : null}
    </>
  )
}

/** Chrome's own words when localixd ended, for whoever is helping the person. */
function WhatChromeSaid({ state }: { state: WayProps['state'] }) {
  return state.problem === 'ended' ? (
    <FirstMore summary="What Chrome said" said>
      <p>{state.said}</p>
    </FirstMore>
  ) : null
}
