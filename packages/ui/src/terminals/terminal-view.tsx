/**
 * A terminal of the daemon shown in place of the chat, whichever device opened it: its title and
 * folder over it with Back, its screen edge to edge and sized to the place (`terminal-pad.ts`),
 * the hidden field that takes the phone's keyboard (`terminal-field.tsx`) laid over the screen so a
 * tap brings the keyboard up, and the keys the keyboard lacks under it (`terminal-keys-bar.tsx`).
 * The wheel or a trackpad moves through its history, or goes to a full-screen program
 * (`terminal-wheel.ts`); scrolled back into the history, a button goes back to the screen. While the program reads a
 * password, a line says what is typed is not shown. Back stops showing it here; the program goes
 * on. One that ended says how, and Close lets it go on every device. In a pane (`frame: 'pane'`,
 * a workspace's tab that names it) it fills its place instead of the screen, with no head; its key
 * bar shows only where the main pointer is a finger, a device with no keyboard of its own
 * (`keysShown`). Find (⌘F, or the head's Find on a phone) opens a
 * row under the screen (`terminal-find.tsx`) that searches the screen and its history. While it is
 * drawn, an agent's screenshot of it is a picture of it as drawn (`terminal-shot.ts`).
 */
import type { Intent, ShownTerminal, TerminalEntry, TerminalKey } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { TerminalScreen } from '../controls/terminal-screen.tsx'
import { useCoarse } from '../lib/screen.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { TerminalField } from './terminal-field.tsx'
import { TerminalFind } from './terminal-find.tsx'
import type { TerminalLinksConfig } from './terminal-interact.ts'
import { useBodyFocus, useTerminalClipboard, useTerminalLinks } from './terminal-interact.ts'
import { TerminalKeysBar } from './terminal-keys-bar.tsx'
import { terminalName } from './terminal-name.ts'
import { usePad } from './terminal-pad.ts'
import { useShotSource } from './terminal-shot.ts'
import { useTerminalFind } from './use-terminal-find.ts'
import { useTerminalWheel } from './terminal-wheel.ts'
import type { Held } from './typed.ts'
import { NONE_HELD } from './typed.ts'

export interface TerminalViewProps {
  readonly shown: ShownTerminal
  /** Its entry in the list: where it runs and what runs in it; null until the list says. */
  readonly entry: TerminalEntry | null
  readonly post: (intent: Intent) => void
  /** Where it is drawn: over the whole screen (the phone's), or filling a pane of a workspace. */
  readonly frame?: 'screen' | 'pane'
}

/** How a program ended, in words. */
export function endedText(end: { readonly code: number | null; readonly signal: number | null }) {
  if (end.signal !== null) return `Ended by signal ${end.signal}`
  return end.code === 0 || end.code === null ? 'Ended' : `Ended with code ${end.code}`
}

/** The line under the screen: starting, reconnecting, ended, failed, or reading a password. */
function Said({ shown, close }: { readonly shown: ShownTerminal; readonly close: () => void }) {
  const { state } = shown
  if (state.at === 'opening')
    return (
      <p className="lx-tty-said">
        <ShimmerText>
          {state.asked
            ? 'Waiting for a yes on the computer: Localix Code there asks to allow a terminal for this device…'
            : 'Starting the shell…'}
        </ShimmerText>
      </p>
    )
  if (state.at === 'recovering')
    return (
      <p className="lx-tty-said">
        <ShimmerText>Reconnecting to the terminal…</ShimmerText>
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

/** Scrolled back into the history: back to the screen. */
function Latest({ post }: { readonly post: (intent: Intent) => void }) {
  return (
    <Button
      className="lx-tty-latest"
      icon="chevron-down"
      onClick={() => post({ type: 'term.scroll', by: null })}
    >
      Latest
    </Button>
  )
}

/** Over the phone's terminal: Back, its title and folder, and Find. */
function Head(props: {
  readonly title: string
  readonly place: string | null
  readonly back: () => void
  readonly finding: boolean
  readonly toggleFind: () => void
}) {
  const { title, place } = props
  return (
    <header className="lx-tty-head">
      <IconButton icon="back" label="Back to the chat" onClick={props.back} />
      <span className="lx-tty-titles">
        <span className="lx-tty-title">{title}</span>
        {place ? <span className="lx-tty-place">{`\u200e${place}\u200e`}</span> : null}
      </span>
      <IconButton
        icon="search"
        label="Find"
        aria-pressed={props.finding}
        onClick={props.toggleFind}
      />
    </header>
  )
}

/** Whether the keys a phone's keyboard lacks show under a running terminal: always on the
 * screen, and in a pane only where the main pointer is a finger. */
export function keysShown(running: boolean, frame: 'screen' | 'pane', finger: boolean): boolean {
  return running && (frame === 'screen' || finger)
}

/** The font the screen's place fits, its size sent as the place changes; a finger's drag and the
 *  wheel move through it, or go to its program (`terminal-pad.ts`, `terminal-wheel.ts`). */
function useScreenPlace(
  body: RefObject<HTMLDivElement | null>,
  shown: ShownTerminal,
  post: (intent: Intent) => void,
  type: ((keys: readonly TerminalKey[]) => void) | null,
): number {
  const scroll = useCallback((by: number) => post({ type: 'term.scroll', by }), [post])
  const bounds = { back: shown.back, history: shown.history, rows: shown.screen.rows }
  const font = usePad({
    place: body,
    resize: (cols, rows) => post({ type: 'term.size', cols, rows }),
    scroll,
    type: type ?? (() => undefined),
    alternate: shown.screen.alternate,
    bounds,
  })
  useTerminalWheel({
    place: body,
    font,
    size: shown.screen,
    screen: { alternate: shown.screen.alternate, mouse: shown.mouse },
    type,
    scroll,
    bounds,
  })
  return font
}

/** The interactive terminal screen body: rendered screen, hidden typing field, and Latest button. */
function TerminalBody(props: {
  readonly body: RefObject<HTMLDivElement | null>
  readonly field: RefObject<HTMLTextAreaElement | null>
  readonly shown: ShownTerminal
  readonly title: string
  readonly running: boolean
  readonly font: number
  readonly held: Held
  readonly type: (keys: readonly TerminalKey[]) => void
  readonly release: () => void
  readonly copy: () => string | null
  readonly paste: () => void
  readonly post: (intent: Intent) => void
  readonly links: TerminalLinksConfig
}) {
  const focus = useBodyFocus(props.body, props.field, props.running)
  return (
    /* Plain taps/clicks focus the hidden typing field; drags and long-presses select text. */
    /* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */
    <div
      className="lx-tty-body"
      ref={props.body}
      onClick={focus.onClick}
      onTouchStart={focus.onTouchStart}
      onTouchEnd={focus.onTouchEnd}
    >
      <TerminalScreen
        screen={props.shown.screen}
        label={props.title}
        type={props.running ? props.type : null}
        font={props.font}
        links={props.links}
        fill
      />
      {props.running ? (
        <TerminalField
          ref={props.field}
          label={`Type into ${props.title}`}
          secret={props.shown.secret}
          type={props.type}
          held={props.held}
          release={props.release}
          copy={props.copy}
          pasteClipboard={props.paste}
        />
      ) : null}
      {props.shown.back > 0 ? <Latest post={props.post} /> : null}
    </div>
  )
}

export function TerminalView({ shown, entry, post, frame = 'screen' }: TerminalViewProps) {
  const body = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [held, setHeld] = useState<Held>(NONE_HELD)
  const running = shown.state.at === 'running'
  const finger = useCoarse()
  const id = 'id' in shown.state ? shown.state.id : null
  const type = useCallback(
    (keys: readonly TerminalKey[]) => post({ type: 'term.keys', keys }),
    [post],
  )
  const font = useScreenPlace(body, shown, post, running ? type : null)
  const clip = useTerminalClipboard(shown, body, running, type)
  const links = useTerminalLinks(entry, shown.mouse, post)
  useEffect(() => {
    if (running) field.current?.focus({ preventScroll: true })
  }, [running, id])
  const find = useTerminalFind(post, id, field, body)
  useShotSource(id, shown.screen, body)
  const release = useCallback(() => setHeld(NONE_HELD), [])
  const hold = (mod: keyof Held) => setHeld((was) => ({ ...was, [mod]: !was[mod] }))
  const title = terminalName(entry, shown.title)
  return (
    <section
      className="lx-tty-view"
      data-frame={frame}
      aria-label={title}
      onKeyDownCapture={find.onKeyDownCapture}
    >
      {frame === 'pane' ? null : (
        <Head
          title={title}
          place={entry?.cwd ?? null}
          back={() => post({ type: 'term.hide' })}
          finding={find.open}
          toggleFind={find.toggle}
        />
      )}
      <TerminalBody
        body={body}
        field={field}
        shown={shown}
        title={title}
        running={running}
        font={font}
        held={held}
        type={type}
        release={release}
        copy={clip.copy}
        paste={clip.paste}
        post={post}
        links={links}
      />
      {find.open ? (
        <TerminalFind
          found={shown.screen.found}
          step={find.step}
          close={find.close}
          field={find.field}
        />
      ) : null}
      <Said shown={shown} close={() => id !== null && post({ type: 'term.close', id })} />
      {keysShown(running, frame, finger) ? (
        <TerminalKeysBar
          type={type}
          held={held}
          hold={hold}
          release={release}
          copy={clip.copy}
          paste={clip.paste}
        />
      ) : null}
    </section>
  )
}
