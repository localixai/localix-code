/**
 * The keys a phone's keyboard lacks, in one row over it: Escape, Tab, Control and Alt, the arrows,
 * and the characters a shell needs that a phone keeps a page away. Control and Alt are held for
 * the next key, from the bar or the keyboard, and shown held until it is sent; an arrow held down
 * repeats as a keyboard's does. A press never takes the focus, so the keyboard stays up. The row
 * scrolls sideways when the screen is narrow, each key a thumb's width.
 */
import type { TerminalKey } from '@localix-code/contracts'
import type { PointerEvent } from 'react'
import { useEffect, useRef } from 'react'

import { pressed } from '../controls/terminal-keys.ts'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { useEdges } from '../lib/use-edges.ts'
import type { Held } from './typed.ts'
import { heldKey } from './typed.ts'

/** How long a held key waits before it repeats, and how often it repeats then, in ms. */
const REPEAT_AFTER = 400
const REPEAT_EVERY = 60

/** A key of the bar: what it sends with what is held, or the modifier it holds. */
interface Bar {
  readonly label: string
  /** A glyph drawn in place of the label, for a key whose label is a symbol too small to read. */
  readonly icon?: IconName
  readonly name: string
  /** What it sends; absent for Control and Alt, which hold `mod` for the next key. */
  readonly send?: (held: Held) => TerminalKey
  readonly mod?: keyof Held
  /** It repeats while held down, as an arrow does. */
  readonly repeats?: true
}

/** A key named by its place, with what is held added. */
const named =
  (code: string, text: string | null = null) =>
  (held: Held): TerminalKey => {
    const key = pressed(code, text)
    if (!('mods' in key) || (!held.ctrl && !held.alt)) return key
    return { ...key, mods: { ...key.mods, ctrl: held.ctrl, alt: held.alt } }
  }

/** A character, typed with what is held. */
const typing = (char: string) => (held: Held) => heldKey(char, held)

const BAR: readonly Bar[] = [
  { label: 'Esc', name: 'Escape', send: named('Escape') },
  { label: 'Tab', name: 'Tab', send: named('Tab', '\t') },
  { label: 'Ctrl', name: 'Control', mod: 'ctrl' },
  { label: 'Alt', name: 'Alt', mod: 'alt' },
  { label: '←', icon: 'arrow-left', name: 'Left', send: named('ArrowLeft'), repeats: true },
  { label: '↓', icon: 'arrow-down', name: 'Down', send: named('ArrowDown'), repeats: true },
  { label: '↑', icon: 'arrow-up', name: 'Up', send: named('ArrowUp'), repeats: true },
  { label: '→', icon: 'arrow-right', name: 'Right', send: named('ArrowRight'), repeats: true },
  { label: '|', name: 'Pipe', send: typing('|') },
  { label: '/', name: 'Slash', send: typing('/') },
  { label: '-', name: 'Minus', send: typing('-') },
  { label: '~', name: 'Tilde', send: typing('~') },
  { label: '*', name: 'Asterisk', send: typing('*') },
  { label: '&', name: 'Ampersand', send: typing('&') },
]

export interface TerminalKeysBarProps {
  readonly type: (keys: readonly TerminalKey[]) => void
  readonly held: Held
  readonly hold: (mod: keyof Held) => void
  readonly release: () => void
  readonly copy?: () => void
  readonly paste?: () => void
}

/** Prevents focus steal on touch pointer down and invokes `act`. */
const tapWithoutBlur = (act: () => void) => (event: PointerEvent<HTMLButtonElement>) => {
  event.preventDefault()
  act()
}

/** Touch-friendly Copy and Paste keys placed at the start of the mobile key bar. */
function ClipboardKeys({
  copy,
  paste,
}: {
  readonly copy?: () => void
  readonly paste?: () => void
}) {
  return (
    <>
      {copy ? (
        <button
          type="button"
          className="lx-tty-key"
          aria-label="Copy"
          onPointerDown={tapWithoutBlur(copy)}
        >
          <Icon name="copy" size={16} />
        </button>
      ) : null}
      {paste ? (
        <button
          type="button"
          className="lx-tty-key"
          aria-label="Paste"
          onPointerDown={tapWithoutBlur(paste)}
        >
          Paste
        </button>
      ) : null}
    </>
  )
}

export function TerminalKeysBar({ type, held, hold, release, copy, paste }: TerminalKeysBarProps) {
  const repeat = useRef<number | null>(null)
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  const stop = () => {
    if (repeat.current !== null) clearTimeout(repeat.current)
    repeat.current = null
  }
  useEffect(() => stop, [])
  const press = (bar: Bar) => (event: PointerEvent<HTMLButtonElement>) => {
    // The field keeps the focus, so the phone's keyboard stays up.
    event.preventDefault()
    if (bar.mod !== undefined) return hold(bar.mod)
    if (bar.send === undefined) return
    const key = bar.send(held)
    type([key])
    if (held.ctrl || held.alt) release()
    if (bar.repeats !== true) return
    stop()
    const again = (after: number) => {
      repeat.current = window.setTimeout(() => {
        type([key])
        again(REPEAT_EVERY)
      }, after)
    }
    again(REPEAT_AFTER)
  }
  return (
    <div
      ref={row}
      className="lx-across lx-tty-keys"
      role="toolbar"
      aria-label="Keys"
      data-fade-start={edges.start ? '' : undefined}
      data-fade-end={edges.end ? '' : undefined}
    >
      <ClipboardKeys {...(copy ? { copy } : {})} {...(paste ? { paste } : {})} />
      {BAR.map((bar) => {
        const on = bar.mod !== undefined && held[bar.mod]
        return (
          <button
            key={bar.name}
            type="button"
            className="lx-tty-key"
            aria-label={bar.name}
            aria-pressed={bar.mod === undefined ? undefined : on}
            onPointerDown={press(bar)}
            onPointerUp={stop}
            onPointerCancel={stop}
            onPointerLeave={stop}
          >
            {bar.icon ? <Icon name={bar.icon} size={16} /> : bar.label}
          </button>
        )
      })}
    </div>
  )
}
