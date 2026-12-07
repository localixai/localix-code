/**
 * An agent's sign-in program the daemon runs on a terminal of its own (a terminal way), drawn in
 * the sign-in (`agent-sign-in.tsx`) the same on every host: the program's screen as the daemon
 * keeps it, which takes the keyboard when focused; the keys a phone's keyboard lacks (arrows,
 * Escape, Tab, Enter); a field for text (a search, a key, the code a page gave); and Cancel,
 * which closes it. Once it ends signed in, the agent is asked how it stands (the core does), and
 * the ui moves on as the agent says.
 */
import type { FormEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { HarnessId, SignInTerminal, TerminalKey } from '@localix-code/contracts'
import { rowText } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { Fold } from '../controls/fold.tsx'
import { pressed } from '../controls/terminal-keys.ts'
import { TerminalScreen } from '../controls/terminal-screen.tsx'
import { useHost } from '../host.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'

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

/** The program under way, or ended signed in while the agent is asked. */
export function SignInRunning({ run }: { readonly run: SignInTerminal }) {
  const host = useHost()
  const type = useType(run.id)
  const running = run.state.at === 'running'
  const opened = useRef(false)
  const screen = useRef<HTMLDivElement>(null)
  // The program takes the keyboard as it starts, as a terminal opened for it would.
  useEffect(() => {
    if (!running || opened.current) return
    opened.current = true
    screen.current?.querySelector<HTMLElement>('.lx-signin-screen')?.focus()
  }, [running])
  return (
    <div className="lx-agents-ask">
      <p className="lx-agents-ask-say">
        {run.state.at === 'opening' ? <ShimmerText>Starting the sign-in…</ShimmerText> : null}
        {running ? 'Answer the program below: the arrows move, Enter picks.' : null}
        {run.state.at === 'ended' ? <ShimmerText>Checking the sign-in…</ShimmerText> : null}
      </p>
      <div ref={screen}>
        <TerminalScreen screen={run.screen} label="Sign-in program" type={running ? type : null} />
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
      <div className="lx-agents-ask-actions">
        <Button look="quiet" onClick={() => host.post({ type: 'agent.signin.cancel', id: run.id })}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
