/**
 * An agent's sign-in program the daemon runs on a terminal of its own (a terminal way), drawn in
 * the sign-in (`agent-sign-in.tsx`) the same on every host. What the program asks is read from
 * its screen (`sign-in-read.ts`). A page to open is a step, not a terminal: where to continue,
 * the code to type there, the button that opens it, and the program itself one step away (Show
 * the Program) for the rare one that asks more. A program that names no page (a menu, a prompt)
 * is answered on its screen: it takes the keyboard when focused, with the keys a phone's keyboard
 * lacks (arrows, Escape, Tab, Enter) and a field for text. Cancel closes it. Once it ends well
 * the agent is asked how it stands (the core does); an agent that cannot say, or still says it
 * is signed out, is told plainly rather than checked forever.
 */
import type { FormEvent, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { HarnessId, SignInAsked, SignInTerminal, TerminalKey } from '@localix-code/contracts'
import { rowText, screenLines } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { Fold } from '../controls/fold.tsx'
import { pressed } from '../controls/terminal-keys.ts'
import { TerminalScreen } from '../controls/terminal-screen.tsx'
import { useHost } from '../host.tsx'
import { FAR_WAYS } from '../machines/machine-list.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useSlots } from '../slots.tsx'
import type { SignInPage, SignInRead } from './sign-in-read.ts'
import { readSignIn } from './sign-in-read.ts'

/** The keys a phone's keyboard lacks, by their place on a keyboard. */
const KEYS = [
  { label: 'Esc', name: 'Escape', key: pressed('Escape') },
  { label: 'Tab', name: 'Tab', key: pressed('Tab', '\t') },
  { label: '↑', name: 'Up', key: pressed('ArrowUp') },
  { label: '↓', name: 'Down', key: pressed('ArrowDown') },
  { label: '⌫', name: 'Backspace', key: pressed('Backspace') },
  { label: 'Enter', name: 'Enter', key: pressed('Enter', '\r') },
] as const

/** The screen's rows down to the last one with text: what a person reads of it. */
export function screenText(run: SignInTerminal): readonly string[] {
  const rows = run.screen.lines.map(rowText)
  let end = rows.length
  while (end > 0 && rows[end - 1] === '') end -= 1
  return rows.slice(0, end)
}

/** Sends what the person typed into `id`'s program. */
function useType(id: HarnessId) {
  const host = useHost()
  return (keys: readonly TerminalKey[]) => host.post({ type: 'agent.signin.keys', id, keys })
}

/** Text typed into the program and Enter after it: a search, a key, the code a page gave. */
function TypeField({ type }: { readonly type: (keys: readonly TerminalKey[]) => void }) {
  const [text, setText] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (text === '') return
    type([{ type: 'text', text }, pressed('Enter', '\r')])
    setText('')
  }
  return (
    <form className="lx-signin-code" onSubmit={submit} noValidate>
      <input
        className="lx-input"
        aria-label="Type into the sign-in program"
        placeholder="Type here"
        value={text}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="lx-button lx-button-ink" disabled={text === ''}>
        <span className="lx-button-label">Send</span>
      </button>
    </form>
  )
}

/** The program's own words, folded: what it said before it stopped. */
export function RunDetails({ lines }: { readonly lines: readonly string[] }) {
  if (lines.length === 0) return null
  return (
    <Fold summary="Details" className="lx-signin-details">
      <pre className="lx-signin-lines">{lines.join('\n')}</pre>
    </Fold>
  )
}

/** The program's own screen with what answering it by hand needs: the keys and the field. */
function Program(props: {
  readonly run: SignInTerminal
  /** It takes the keyboard as it starts, as a terminal opened for it would. */
  readonly focused: boolean
}) {
  const { run } = props
  const type = useType(run.id)
  const running = run.state.at === 'running'
  const opened = useRef(false)
  const screen = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!running || !props.focused || opened.current) return
    opened.current = true
    screen.current?.querySelector<HTMLElement>('.lx-signin-screen')?.focus()
  }, [running, props.focused])
  return (
    <>
      <div ref={screen}>
        <TerminalScreen
          screen={run.screen}
          label="Sign-in program"
          type={running ? type : null}
          tabMoves
        />
      </div>
      {running ? (
        <div className="lx-signin-keys" role="group" aria-label="Keys">
          {KEYS.map((key) => (
            <Button
              key={key.name}
              look="quiet"
              aria-label={key.name}
              onClick={() => type([key.key])}
            >
              {key.label}
            </Button>
          ))}
        </div>
      ) : null}
      {running ? <TypeField type={type} /> : null}
    </>
  )
}

/** The machine in use when it is reached from afar, by its name; null for one of this device. */
export function useFarMachine(): string | null {
  const machines = useSlots().machines
  const entry = machines?.list.find((each) => each.id === machines.current)
  return entry && FAR_WAYS[entry.way] ? entry.name : null
}

/** A page that comes back to the machine's own loopback ends only in a browser there. */
function LoopbackNote({ page }: { readonly page: SignInPage }) {
  const machine = useFarMachine()
  if (!page.loopback || machine === null) return null
  return (
    <p className="lx-signin-note" role="note">
      This way finishes on {machine} itself: open the page in a browser on that computer.
    </p>
  )
}

/** The step a program's page is: where to continue, its code, and the program one step away. */
function PageStep(props: { readonly run: SignInTerminal; readonly read: SignInRead }) {
  const { page, code } = props.read
  if (page === null) return null
  return (
    <>
      <p className="lx-agents-ask-say">
        {code === null ? `Continue on ${page.site}.` : `Enter this code on ${page.site}.`}
      </p>
      {code === null ? null : <CopyCommand command={code} label="Copy the code" />}
      <LoopbackNote page={page} />
      <p className="lx-agents-ask-say">
        <ShimmerText>Waiting for you to finish there…</ShimmerText>
      </p>
      <Fold summary="Show the Program" className="lx-signin-details">
        <Program run={props.run} focused={false} />
      </Fold>
    </>
  )
}

/** What an ended program's place says, by what the agent was asked (S5, LS-TYPE-3). */
const ENDED: { readonly [A in SignInAsked]: ReactNode } = {
  none: null,
  asked: <ShimmerText>Checking the sign-in…</ShimmerText>,
  said: 'The program finished, but the agent still says it is signed out.',
  silent: 'The sign-in finished. This agent can’t say who is signed in.',
}

/** Whether the ended program's place still waits, and so only Cancel stands under it. */
const WAITS: { readonly [A in SignInAsked]: boolean } = {
  none: false,
  asked: true,
  said: false,
  silent: false,
}

/** The program ended well: the agent is asked, or what came of it once it is not. */
function Ended({ run, agent }: { readonly run: SignInTerminal; readonly agent: SignInAsked }) {
  const host = useHost()
  const away = () => host.post({ type: 'agent.signin.cancel', id: run.id })
  return (
    <div className="lx-agents-ask">
      <p className="lx-agents-ask-say" role={WAITS[agent] ? undefined : 'status'}>
        {ENDED[agent]}
      </p>
      <RunDetails lines={screenText(run)} />
      <div className="lx-agents-ask-actions">
        {WAITS[agent] ? (
          <Button look="quiet" onClick={away}>
            Cancel
          </Button>
        ) : (
          <>
            <Button
              look="quiet"
              onClick={() => host.post({ type: 'agent.signin', id: run.id, method: run.method })}
            >
              Try Again
            </Button>
            <Button look="ink" onClick={away}>
              Done
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

/** The program under way, or ended well while the agent is asked. */
export function SignInRunning({ run }: { readonly run: SignInTerminal }) {
  const host = useHost()
  if (run.state.at === 'ended') return <Ended run={run} agent={run.state.agent} />
  const running = run.state.at === 'running'
  const read = running ? readSignIn(screenLines(run.screen)) : { page: null, code: null }
  return (
    <div className="lx-agents-ask">
      {read.page === null ? (
        <>
          <p className="lx-agents-ask-say">
            {running ? (
              'Answer the program below: the arrows move, Enter picks.'
            ) : (
              <ShimmerText>Starting the sign-in…</ShimmerText>
            )}
          </p>
          <Program run={run} focused />
        </>
      ) : (
        <PageStep run={run} read={read} />
      )}
      <div className="lx-agents-ask-actions">
        <Button look="quiet" onClick={() => host.post({ type: 'agent.signin.cancel', id: run.id })}>
          Cancel
        </Button>
        {read.page === null ? null : (
          <a
            className="lx-button lx-button-ink"
            href={read.page.url}
            target="_blank"
            rel="noreferrer"
            data-lx-asked=""
          >
            <span className="lx-button-label">Open Sign-In Page</span>
          </a>
        )}
      </div>
    </div>
  )
}
