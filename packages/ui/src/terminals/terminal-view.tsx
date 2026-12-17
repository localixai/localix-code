/**
 * A terminal of the daemon shown in place of the chat, whichever device opened it: its title and
 * folder over it with Back, its screen edge to edge and sized to the place (`terminal-pad.ts`),
 * the hidden field that takes the phone's keyboard (`terminal-field.tsx`) laid over the screen so a
 * tap brings the keyboard up, and the keys the keyboard lacks under it (`terminal-keys-bar.tsx`).
 * The wheel or a trackpad moves through its history, or goes to a full-screen program
 * (`terminal-wheel.ts`); scrolled back into the history, a button goes back to the screen. When
 * another device resized the same PTY, interacting with this terminal (or pressing Fit) reclaims
 * this viewport's dimensions without fighting passive viewers.
 */
import type { Intent, ShownTerminal, TerminalEntry, TerminalKey } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { TerminalScreen } from '../controls/terminal-screen.tsx'
import { useCoarse } from '../lib/screen.ts'
import { endedText, TerminalFloating, TerminalHead, TerminalSaid } from './terminal-chrome.tsx'
import { TerminalField } from './terminal-field.tsx'
import { TerminalFind } from './terminal-find.tsx'
import { hasSelectionIn, selectAllIn } from './terminal-copy.ts'
import type { TerminalLinksConfig } from './terminal-interact.ts'
import {
  openTerminalLinkAt,
  useBodyFocus,
  useTerminalClipboard,
  useTerminalLinks,
} from './terminal-interact.ts'
import { TerminalKeysBar } from './terminal-keys-bar.tsx'
import { terminalName } from './terminal-name.ts'
import type { PadState } from './terminal-pad.ts'
import { isSizeMismatch, usePad } from './terminal-pad.ts'
import { useShotSource } from './terminal-shot.ts'
import { useTerminalFind } from './use-terminal-find.ts'
import { useTerminalWheel } from './terminal-wheel.ts'
import type { Held } from './typed.ts'
import { NONE_HELD } from './typed.ts'

export { endedText }

export interface TerminalViewProps {
  readonly shown: ShownTerminal
  /** Its entry in the list: where it runs and what runs in it; null until the list says. */
  readonly entry: TerminalEntry | null
  readonly post: (intent: Intent) => void
  /** Where it is drawn: over the whole screen (the phone's), or filling a pane of a workspace. */
  readonly frame?: 'screen' | 'pane'
}

/** Whether the keys a phone's keyboard lacks show under a running terminal: always on the
 * screen, and in a pane only where the main pointer is a finger. */
export function keysShown(running: boolean, frame: 'screen' | 'pane', finger: boolean): boolean {
  return running && (frame === 'screen' || finger)
}

/** The font and fitted cell size for `body`, its size sent on change, and a refit callback for
 *  reclaiming the PTY dimensions when another device resized it (`terminal-pad.ts`). */
function useScreenPlace(
  body: RefObject<HTMLDivElement | null>,
  shown: ShownTerminal,
  post: (intent: Intent) => void,
  type: ((keys: readonly TerminalKey[]) => void) | null,
): PadState {
  const scroll = useCallback((by: number) => post({ type: 'term.scroll', by }), [post])
  const bounds = { back: shown.back, history: shown.history, rows: shown.screen.rows }
  const pad = usePad({
    place: body,
    resize: (cols, rows) => post({ type: 'term.size', cols, rows }),
    scroll,
    type: type ?? (() => undefined),
    alternate: shown.screen.alternate,
    bounds,
  })
  useTerminalWheel({
    place: body,
    font: pad.font,
    size: shown.screen,
    screen: { alternate: shown.screen.alternate, mouse: shown.mouse },
    type,
    scroll,
    bounds,
  })
  return pad
}

/** Delays showing the Fit button slightly so normal local resizes never flicker it. */
function useSettledMismatch(active: boolean): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!active) {
      setShown(false)
      return undefined
    }
    const timer = window.setTimeout(() => setShown(true), 250)
    return () => clearTimeout(timer)
  }, [active])
  return active && shown
}

/** The interactive terminal screen body: rendered screen, hidden typing field, and floating acts. */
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
  readonly mismatched: boolean
  readonly refit: () => void
  readonly onFocusBack: () => void
}) {
  const focus = useBodyFocus(props.body, props.field, props.running, {
    onTapAt: (point) =>
      openTerminalLinkAt(props.body.current, props.shown.screen, props.links, point),
  })
  const screenEl = () => props.body.current?.querySelector<HTMLElement>('.lx-signin-screen') ?? null
  return (
    /* Plain taps/clicks focus the hidden typing field; drags and long-presses select text. */
    /* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */
    <div
      className="lx-tty-body"
      ref={props.body}
      onClick={(event) => {
        focus.onClick(event)
        if (!event.defaultPrevented) props.onFocusBack()
      }}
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
          hasSelection={() => hasSelectionIn(screenEl())}
          copy={props.copy}
          selectAll={() => selectAllIn(screenEl())}
          pasteClipboard={props.paste}
        />
      ) : null}
      <TerminalFloating
        back={props.shown.back > 0}
        mismatched={props.mismatched}
        post={props.post}
        refit={props.refit}
      />
    </div>
  )
}

/** Coordinates active-viewer size reclamation and keystroke forwarding for a running terminal. */
function useTerminalInput(
  body: RefObject<HTMLDivElement | null>,
  shown: ShownTerminal,
  post: (intent: Intent) => void,
  running: boolean,
) {
  const refitRef = useRef<() => void>(() => undefined)
  const staleSize = useRef(false)
  const reclaimIfStale = useCallback(() => {
    if (staleSize.current) refitRef.current()
  }, [])
  const type = useCallback(
    (keys: readonly TerminalKey[]) => {
      reclaimIfStale()
      post({ type: 'term.keys', keys })
    },
    [post, reclaimIfStale],
  )
  const pad = useScreenPlace(body, shown, post, running ? type : null)
  refitRef.current = pad.refit
  staleSize.current =
    running &&
    pad.fitted !== null &&
    (shown.screen.cols !== pad.fitted.cols || shown.screen.rows !== pad.fitted.rows)
  const mismatched = useSettledMismatch(running && isSizeMismatch(shown.screen, pad.fitted))
  return { pad, type, mismatched, reclaimIfStale }
}

export function TerminalView({ shown, entry, post, frame = 'screen' }: TerminalViewProps) {
  const body = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [held, setHeld] = useState<Held>(NONE_HELD)
  const running = shown.state.at === 'running'
  const finger = useCoarse()
  const id = 'id' in shown.state ? shown.state.id : null
  const { pad, type, mismatched, reclaimIfStale } = useTerminalInput(body, shown, post, running)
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
        <TerminalHead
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
        font={pad.font}
        held={held}
        type={type}
        release={release}
        copy={clip.copy}
        paste={clip.paste}
        post={post}
        links={links}
        mismatched={mismatched}
        refit={pad.refit}
        onFocusBack={reclaimIfStale}
      />
      {find.open ? (
        <TerminalFind
          found={shown.screen.found}
          step={find.step}
          close={find.close}
          field={find.field}
        />
      ) : null}
      <TerminalSaid shown={shown} close={() => id !== null && post({ type: 'term.close', id })} />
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
