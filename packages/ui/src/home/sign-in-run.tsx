/**
 * An agent's sign-in program the daemon runs on a terminal of its own (a terminal way), as the
 * sign-in (`agent-sign-in.tsx`) draws it, the same on every host. What the program asks is read from
 * its screen (`sign-in-read.ts`) and asked in the ui's own words: a page to finish on, a code or a
 * key to type back. The program itself is a press away, in the window's own terminal
 * (`sign-in-terminal.tsx`), and is where one that asks anything else (a menu) is answered. Cancel
 * closes it. Once it ends well the agent is asked how it stands (the core does); an agent that
 * cannot say, or still says it is signed out, is told plainly rather than checked forever.
 */
import type { FormEvent, ReactNode } from 'react'
import { useState } from 'react'
import type { HarnessId, SignInAsked, SignInTerminal, TerminalKey } from '@localix-code/contracts'
import { rowText, screenLines } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { Fold } from '../controls/fold.tsx'
import { pressed } from '../controls/terminal-keys.ts'
import { useHost } from '../host.tsx'
import { FAR_WAYS } from '../machines/machine-list.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useSlots } from '../slots.tsx'
import type { SignInPage, SignInPaste, SignInRead } from './sign-in-read.ts'
import { readSignIn } from './sign-in-read.ts'
import { SignInRow } from './sign-in-row.tsx'
import { CancelSignIn, SignInStep } from './sign-in-step.tsx'
import { SignInTerminalSheet } from './sign-in-terminal.tsx'

const PASTE_FIELD: {
  readonly [P in SignInPaste]: { readonly placeholder: string; readonly secret: boolean }
} = {
  url: { placeholder: 'Paste callback URL or code', secret: false },
  code: { placeholder: 'Paste authorization code', secret: false },
  secret: { placeholder: 'Paste API key or token', secret: true },
}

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
function TypeField(props: {
  readonly type: (keys: readonly TerminalKey[]) => void
  readonly placeholder: string
  readonly secret: boolean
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
        aria-label={props.placeholder}
        placeholder={props.placeholder}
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

/** What the program asks to be typed back, as its row or its sentence names it. */
const ASKS: { readonly [P in SignInPaste]: string } = {
  url: 'the Address It Ended On',
  code: 'a Code',
  secret: 'a Key',
}

/** What a step of the program is drawn from: what its screen asks, and the acts on it. */
interface Asked {
  readonly read: SignInRead
  /** The field for what it asks to be typed back; null where it asks nothing. */
  readonly field: ReactNode
  readonly terminal: () => void
  readonly cancel: () => void
}

/** A page to finish on. The program's own browser is on its computer: from afar the page is still to
 *  be opened here, and what it gives back is brought by hand. */
function PageAsked({ page, asked }: { readonly page: SignInPage; readonly asked: Asked }) {
  const { read, field } = asked
  const far = useFarMachine() !== null
  const [opened, setOpened] = useState(false)
  const needed = far || read.paste === 'secret'
  return (
    <SignInStep
      url={page.url}
      site={page.site}
      code={read.code}
      opened={opened || (read.browser && !far)}
      open={() => setOpened(true)}
      cancel={asked.cancel}
      note={<LoopbackNote page={page} />}
      given={read.paste ? { what: ASKS[read.paste], needed, field } : null}
      terminal={asked.terminal}
    />
  )
}

/** No page: a thing to type back, or questions of the program's own, asked in its terminal. */
function PlainAsked(props: { readonly name: string; readonly asked: Asked }) {
  const { name, asked } = props
  const { paste } = asked.read
  return (
    <div className="lx-agents-ask lx-signin-step">
      <p className="lx-signin-lead" role="status">
        {paste
          ? `${name} asks for ${ASKS[paste].toLowerCase()}.`
          : `${name} asks the rest in its terminal.`}
      </p>
      {asked.field}
      {paste ? (
        <ul className="lx-signin-ways">
          <SignInRow name="Show the Terminal" glyph="chevron-right" run={asked.terminal} />
        </ul>
      ) : (
        <Button look="ink" block onClick={asked.terminal}>
          Open the Terminal
        </Button>
      )}
      <CancelSignIn cancel={asked.cancel} />
    </div>
  )
}

/** The program has said nothing yet, or only that a browser opens: its page is on the way. */
function Starting({ cancel }: { readonly cancel: () => void }) {
  return (
    <div className="lx-agents-ask lx-signin-step">
      <p className="lx-signin-lead" role="status">
        <ShimmerText>Starting the sign-in…</ShimmerText>
      </p>
      <CancelSignIn cancel={cancel} />
    </div>
  )
}

/** The program under way, as the one step it is, and its terminal over it once asked for. */
function Asking(props: {
  readonly run: SignInTerminal
  readonly name: string
  readonly cancel: () => void
}) {
  const { run, name, cancel } = props
  const type = useType(run.id)
  const [sheet, setSheet] = useState(false)
  const lines = run.state.at === 'running' ? screenLines(run.screen) : []
  const read = readSignIn(lines)
  const field = read.paste ? <TypeField type={type} {...PASTE_FIELD[read.paste]} /> : null
  const asked: Asked = { read, field, terminal: () => setSheet(true), cancel }
  const silent = lines.every((line) => line.trim() === '') || (read.browser && !read.paste)
  const step = silent ? <Starting cancel={cancel} /> : <PlainAsked name={name} asked={asked} />
  return (
    <>
      {read.page === null ? step : <PageAsked page={read.page} asked={asked} />}
      <SignInTerminalSheet run={run} name={name} open={sheet} close={() => setSheet(false)} />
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
export function SignInRunning(props: { readonly run: SignInTerminal; readonly name?: string }) {
  const { run, name = 'The agent' } = props
  const host = useHost()
  if (run.state.at === 'ended') {
    const asked = run.state.agent
    const under = <RunDetails lines={screenText(run)} />
    return (
      <SignInEnded id={run.id} method={run.method} asked={asked} say={ENDED[asked]} under={under} />
    )
  }
  const cancel = () => host.post({ type: 'agent.signin.cancel', id: run.id })
  return <Asking run={run} name={name} cancel={cancel} />
}
