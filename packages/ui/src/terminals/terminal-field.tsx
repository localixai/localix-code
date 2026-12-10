/**
 * The hidden field a terminal takes its typing through, laid over the screen: a tap on the screen
 * focuses it and the phone's keyboard comes up. What the keyboard edits is read as keys
 * (`typed.ts`), sent as it is typed, a word's correction too; a key the keyboard does say (Enter,
 * the arrows, Tab, Escape, a key with Control, from a keyboard plugged in) is sent as that key; a
 * paste is one paste, so the program knows it was pasted. The field goes back to its guard after
 * a line, and when it grows long, never while the keyboard composes a word.
 */
import type { TerminalKey } from '@localix-code/contracts'
import type { ClipboardEvent, KeyboardEvent, TouchEvent } from 'react'
import { forwardRef, useRef } from 'react'

import { keyOf, NAMED_KEYS } from '../controls/terminal-keys.ts'
import type { Held } from './typed.ts'
import { GUARD, typedBetween } from './typed.ts'

/** Past this many characters the field goes back to its guard. */
const LONG = 256

/** A touch shorter and stiller than this is a tap; a longer one is the system's own (Paste). */
const TAP = { ms: 400, px: 10 }

export interface TerminalFieldProps {
  readonly label: string
  /** Whether the program reads a password: the keyboard offers no words then. */
  readonly secret: boolean
  readonly type: (keys: readonly TerminalKey[]) => void
  /** What the key bar holds for the next key; `release` lets it go once that key is sent. */
  readonly held: Held
  readonly release: () => void
}

/**
 * The caret at the field's end, where typing goes: a focus given by a tap rather than by the field
 * itself puts it at the start, before the guard, and a letter typed there would read as the
 * letter with the guard after it.
 */
function toEnd(field: HTMLTextAreaElement): void {
  const end = field.value.length
  // A selection a long press made is the system's, for its Paste; only a caret is moved.
  if (field.selectionStart !== field.selectionEnd || field.selectionStart === end) return
  field.setSelectionRange(end, end)
}

/** A key event with what the key bar holds added to it. */
function withHeld(key: TerminalKey, held: Held): TerminalKey {
  if (!('mods' in key)) return key
  return {
    ...key,
    mods: { ...key.mods, ctrl: key.mods.ctrl || held.ctrl, alt: key.mods.alt || held.alt },
  }
}

/**
 * A tap brings the keyboard up without the caret's handle a tap into a field draws: the tap
 * itself is kept from the field, and the field is focused, again if the keyboard was put away
 * while it kept the focus. A long press or a drag stays the system's, for its Paste and scroll.
 */
function useTapToFocus() {
  const touch = useRef<{ x: number; y: number; at: number } | null>(null)
  const onTouchStart = (event: TouchEvent<HTMLTextAreaElement>) => {
    const one = event.touches[0]
    touch.current =
      event.touches.length === 1 && one
        ? { x: one.clientX, y: one.clientY, at: event.timeStamp }
        : null
  }
  const onTouchEnd = (event: TouchEvent<HTMLTextAreaElement>) => {
    const began = touch.current
    const one = event.changedTouches[0]
    touch.current = null
    if (began === null || one === undefined) return
    const still = Math.hypot(one.clientX - began.x, one.clientY - began.y) < TAP.px
    if (!still || event.timeStamp - began.at > TAP.ms) return
    event.preventDefault()
    const field = event.currentTarget
    if (document.activeElement === field) field.blur()
    field.focus({ preventScroll: true })
  }
  return { onTouchStart, onTouchEnd }
}

export const TerminalField = forwardRef<HTMLTextAreaElement, TerminalFieldProps>(
  function TerminalField({ label, secret, type, held, release }, ref) {
    const last = useRef(GUARD)
    const composing = useRef(false)
    const tap = useTapToFocus()
    const send = (keys: readonly TerminalKey[]) => {
      if (keys.length === 0) return
      type(keys)
      if (held.ctrl || held.alt) release()
    }
    const settle = (field: HTMLTextAreaElement, done = false) => {
      if (composing.current) return
      const spent = done || field.value.includes('\n') || field.value.length >= LONG
      if (!spent && field.value.startsWith(GUARD)) return
      field.value = GUARD
      last.current = GUARD
    }
    const onInput = (event: { currentTarget: HTMLTextAreaElement }) => {
      const field = event.currentTarget
      send(typedBetween(last.current, field.value, held))
      last.current = field.value
      settle(field)
    }
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing || event.key === 'Unidentified') return
      const modded = event.ctrlKey || event.altKey || event.metaKey
      if (!NAMED_KEYS.has(event.key) && !modded) return
      const key = keyOf(event)
      if (key === null) return
      event.preventDefault()
      send([withHeld(key, held)])
      // A line sent is done: the keyboard reads the field as what is being written, so the words
      // of the line before must not stay in it.
      if (event.key === 'Enter') settle(event.currentTarget, true)
    }
    const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const text = event.clipboardData.getData('text/plain')
      event.preventDefault()
      if (text !== '') send([{ type: 'paste', text }])
    }
    return (
      <textarea
        ref={ref}
        className="lx-tty-field"
        aria-label={label}
        defaultValue={GUARD}
        rows={1}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete={secret ? 'one-time-code' : 'off'}
        spellCheck={false}
        enterKeyHint="enter"
        onInput={onInput}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onTouchStart={tap.onTouchStart}
        onTouchEnd={tap.onTouchEnd}
        onFocus={(event) => toEnd(event.currentTarget)}
        onSelect={(event) => toEnd(event.currentTarget)}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={(event) => {
          composing.current = false
          settle(event.currentTarget)
        }}
      />
    )
  },
)
