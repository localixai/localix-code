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
import type { SignInPage, SignInPaste, SignInRead } from './sign-in-read.ts'
import { readSignIn } from './sign-in-read.ts'
import { SignInStep } from './sign-in-step.tsx'

const PASTE_FIELD: {
  readonly [P in SignInPaste]: { readonly placeholder: string; readonly secret: boolean }
} = {
  url: { placeholder: 'Paste callback URL or code', secret: false },
  code: { placeholder: 'Paste authorization code', secret: false },
  secret: { placeholder: 'Paste API key or token', secret: true },
}

/** The keys a phone's keyboard lacks, those a menu is answered by first. */
const KEYS = [
  { label: '↑', name: 'Up', key: pressed('ArrowUp') },
  { label: '↓', name: 'Down', key: pressed('ArrowDown') },
  { label: 'Enter', name: 'Enter', key: pressed('Enter', '\r') },
  { label: 'Esc', name: 'Escape', key: pressed('Escape') },
  { label: 'Tab', name: 'Tab', key: pressed('Tab', '\t') },
  { label: '←', name: 'Left', key: pressed('ArrowLeft') },
  { label: '→', name: 'Right', key: pressed('ArrowRight') },
  { label: 'Space', name: 'Space', key: pressed('Space', ' ') },
  { label: '⌫', name: 'Backspace', key: pressed('Backspace') },
] as const

/** The screen's rows down to the last one with text: what a person reads of it. */
export function screenText(run: SignInTerminal): readonly string[] {
  const rows = run.screen.lines.map(rowText)
  let end = rows.length
  while (end > 0 && rows[end - 1] === '') end -= 1
  return rows.slice(0, end)
}

/** The screen down to the last row with text or the cursor: a short program is no tall empty box. */
function shownOf(screen: SignInTerminal['screen']): SignInTerminal['screen'] {
  let rows = screen.lines.length
  const kept = (screen.cursor?.y ?? 0) + 1
  while (rows > kept && rowText(screen.lines[rows - 1] ?? []) === '') rows -= 1
  return {
    ...screen,
    rows,
    lines: screen.lines.slice(0, rows),
    wrapped: screen.wrapped.slice(0, rows),
  }
}

/** Sends what the person typed into `id`'s program. */
function useType(id: HarnessId) {
  const host = useHost()
  return (keys: readonly TerminalKey[]) => host.post({ type: 'agent.signin.keys', id, keys })
}

/** Text typed into the program and Enter after it: a search, a key, the code a page gave. */
function TypeField(props: {
  readonly type: (keys: readonly TerminalKey[]) => void
  readonly placeholder?: string | undefined
  readonly secret?: boolean | undefined
}) {
  const { type } = props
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
        type={props.secret ? 'password' : 'text'}
        className="lx-input"
        aria-label="Type into the sign-in program"
        placeholder={props.placeholder ?? 'Type here'}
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
  readonly paste?: SignInPaste | undefined
  readonly hideField?: boolean
}) {
  const { run } = props
  const type = useType(run.id)
  const running = run.state.at === 'running'
  const opened = useRef(false)
  const screen = useRef<HTMLDivElement>(null)
  const field = props.paste ? PASTE_FIELD[props.paste] : null
  useEffect(() => {
    if (!running || !props.focused || opened.current) return
    opened.current = true
    screen.current?.querySelector<HTMLElement>('.lx-signin-screen')?.focus()
  }, [running, props.focused])
  return (
    <>
      <div ref={screen}>
        <TerminalScreen
          screen={shownOf(run.screen)}
          label="Sign-in program"
          type={running ? type : null}
          tabMoves
        />
      </div>
      {running ? (
        <div className="lx-signin-keys lx-across" role="group" aria-label="Keys">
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
      {running && !props.hideField ? (
        <TypeField type={type} placeholder={field?.placeholder} secret={field?.secret} />
      ) : null}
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
    <>
      <p className="lx-signin-note" role="note">
        This way finishes on {machine} itself: open the page in a browser on that computer.
      </p>
      <CopyCommand command={page.url} label="Copy the sign-in link" />
    </>
  )
}

/** The step a program's page is: where to continue, its code, what the page gives back, and the
 *  program one step away. */
function PageStep(props: {
  readonly run: SignInTerminal
  readonly read: SignInRead
  readonly page: SignInPage
  readonly cancel: () => void
}) {
  const { run, page } = props
  const { code, paste } = props.read
  const type = useType(run.id)
  const [opened, setOpened] = useState(false)
  const field = paste ? PASTE_FIELD[paste] : null
  return (
    <SignInStep
      url={page.url}
      site={page.site}
      code={code}
      opened={opened}
      open={() => setOpened(true)}
      waits
      cancel={props.cancel}
      note={<LoopbackNote page={page} />}
      field={
        field ? (
          <TypeField type={type} placeholder={field.placeholder} secret={field.secret} />
        ) : null
      }
      more={
        <Fold summary="Show the Program" className="lx-signin-details">
          <Program run={run} focused={false} paste={paste} hideField={field !== null} />
        </Fold>
      }
    />
  )
}

/** What an ended program's place says, by what the agent was asked (S5, LS-TYPE-3). */
const ENDED: { readonly [A in SignInAsked]: ReactNode } = {
  none: null,
  asked: <ShimmerText>Checking the sign-in…</ShimmerText>,
  said: 'The program finished, but the agent still says it is signed out.',
  silent: 'The sign-in finished. This agent can’t say who is signed in.',
}

/** Whether the agent is still being asked, and so only Cancel stands under it. */
const WAITS: { readonly [A in SignInAsked]: boolean } = {
  none: false,
  asked: true,
  said: false,
  silent: false,
}

/** A sign-in of agent `id` by way `method` that ended: the agent is asked how it stands, or what
 *  came of it once it is not, with the way offered again. */
export function SignInEnded(props: {
  readonly id: HarnessId
  readonly method: string
  /** Where the asking stands. */
  readonly asked: SignInAsked
  readonly say: ReactNode
  /** What the way itself says, once there is something to do about it. */
  readonly hint?: string | null
  /** What stands under the words: what the program said. */
  readonly under?: ReactNode
}) {
  const { id, method, hint } = props
  const host = useHost()
  const waits = WAITS[props.asked]
  const away = () => host.post({ type: 'agent.signin.cancel', id })
  return (
    <div className="lx-agents-ask">
      <p className="lx-agents-ask-say" role={waits ? undefined : 'status'}>
        {props.say}
        {hint && !waits ? <span className="lx-signin-hint">{hint}</span> : null}
      </p>
      {props.under}
      <div className="lx-agents-ask-actions">
        {waits ? (
          <Button look="quiet" onClick={away}>
            Cancel
          </Button>
        ) : (
          <>
            <Button look="quiet" onClick={() => host.post({ type: 'agent.signin', id, method })}>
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
  if (run.state.at === 'ended') {
    const asked = run.state.agent
    const under = <RunDetails lines={screenText(run)} />
    return (
      <SignInEnded id={run.id} method={run.method} asked={asked} say={ENDED[asked]} under={under} />
    )
  }
  const running = run.state.at === 'running'
  const read = running ? readSignIn(screenLines(run.screen)) : { page: null, code: null }
  const cancel = () => host.post({ type: 'agent.signin.cancel', id: run.id })
  if (read.page !== null) return <PageStep run={run} read={read} page={read.page} cancel={cancel} />
  return (
    <div className="lx-agents-ask lx-signin-step">
      <div className="lx-signin-wait">
        <p className="lx-agents-ask-say">
          {running ? (
            'Answer the program below: the arrows move, Enter picks, typing searches.'
          ) : (
            <ShimmerText>Starting the sign-in…</ShimmerText>
          )}
        </p>
        <Button look="quiet" onClick={cancel}>
          Cancel
        </Button>
      </div>
      <Program run={run} focused paste={read.paste} />
    </div>
  )
}
