/**
 * A terminal of the daemon shown in place of the chat, whichever device opened it: its title and
 * folder over it with Back, its screen edge to edge and sized to the place (`terminal-pad.ts`),
 * the hidden field that takes the phone's keyboard (`terminal-field.tsx`) laid over the screen so a
 * tap brings the keyboard up, and the keys the keyboard lacks under it (`terminal-keys-bar.tsx`).
 * Scrolled back into the history, a button goes back to the screen. While the program reads a
 * password, a line says what is typed is not shown. Back stops showing it here; the program goes
 * on. One that ended says how, and Close lets it go on every device.
 */
import type { Intent, ShownTerminal, TerminalEntry, TerminalKey } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { TerminalScreen } from '../controls/terminal-screen.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { TerminalField } from './terminal-field.tsx'
import { TerminalKeysBar } from './terminal-keys-bar.tsx'
import { terminalName } from './terminal-name.ts'
import { usePad } from './terminal-pad.ts'
import type { Held } from './typed.ts'
import { NONE_HELD } from './typed.ts'

export interface TerminalViewProps {
  readonly shown: ShownTerminal
  /** Its entry in the list: where it runs and what runs in it; null until the list says. */
  readonly entry: TerminalEntry | null
  readonly post: (intent: Intent) => void
}

/** How a program ended, in words. */
export function endedText(end: { readonly code: number | null; readonly signal: number | null }) {
  if (end.signal !== null) return `Ended by signal ${end.signal}`
  return end.code === 0 || end.code === null ? 'Ended' : `Ended with code ${end.code}`
}

/** The line under the screen: starting, ended, failed, or reading a password. */
function Said({ shown, close }: { readonly shown: ShownTerminal; readonly close: () => void }) {
  const { state } = shown
  if (state.at === 'opening')
    return (
      <p className="lx-tty-said">
        <ShimmerText>Starting the shell…</ShimmerText>
      </p>
    )
  if (state.at === 'failed') return <p className="lx-tty-said lx-tty-said-bad">{state.why}</p>
  if (state.at === 'ended') {
    return (
      <div className="lx-tty-said lx-tty-said-end">
        <span>{endedText(state.end)}</span>
        <Button look="ink" onClick={close}>
          Close
        </Button>
      </div>
    )
  }
  if (!shown.secret) return null
  return <p className="lx-tty-said">The program reads a password: what you type is not shown.</p>
}

export function TerminalView({ shown, entry, post }: TerminalViewProps) {
  const body = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [held, setHeld] = useState<Held>(NONE_HELD)
  const running = shown.state.at === 'running'
  const id = 'id' in shown.state ? shown.state.id : null
  const type = useCallback(
    (keys: readonly TerminalKey[]) => post({ type: 'term.keys', keys }),
    [post],
  )
  const font = usePad({
    place: body,
    resize: (cols, rows) => post({ type: 'term.size', cols, rows }),
    scroll: (by) => post({ type: 'term.scroll', by }),
    type,
    alternate: shown.screen.alternate,
  })
  // The keyboard comes up as a terminal opens, as a terminal opened for typing would.
  useEffect(() => {
    if (running) field.current?.focus()
  }, [running, id])
  const release = useCallback(() => setHeld(NONE_HELD), [])
  const hold = (mod: keyof Held) => setHeld((was) => ({ ...was, [mod]: !was[mod] }))
  const title = terminalName(entry, shown.title)
  const place = entry?.cwd ?? null
  return (
    <section className="lx-tty-view" aria-label={title}>
      <header className="lx-tty-head">
        <IconButton
          icon="back"
          label="Back to the chat"
          onClick={() => post({ type: 'term.hide' })}
        />
        <span className="lx-tty-titles">
          <span className="lx-tty-title">{title}</span>
          {place ? <span className="lx-tty-place">{`\u200e${place}\u200e`}</span> : null}
        </span>
      </header>
      <div className="lx-tty-body" ref={body}>
        <TerminalScreen
          screen={shown.screen}
          label={title}
          type={running ? type : null}
          font={font}
          fill
        />
        {running ? (
          <TerminalField
            ref={field}
            label={`Type into ${title}`}
            secret={shown.secret}
            type={type}
            held={held}
            release={release}
          />
        ) : null}
        {shown.back > 0 ? (
          <Button
            className="lx-tty-latest"
            icon="chevron-down"
            onClick={() => post({ type: 'term.scroll', by: null })}
          >
            Latest
          </Button>
        ) : null}
      </div>
      <Said shown={shown} close={() => id !== null && post({ type: 'term.close', id })} />
      {running ? <TerminalKeysBar type={type} held={held} hold={hold} release={release} /> : null}
    </section>
  )
}
