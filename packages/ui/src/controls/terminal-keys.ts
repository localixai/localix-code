/**
 * What a person types into a terminal drawn on a page, as the key events the daemon encodes for
 * its program (`TerminalKey`): a key by its place on the keyboard (`KeyboardEvent.code`) with what
 * it types and the modifiers held. A modifier pressed alone types nothing, and the system's own
 * copy and paste shortcuts are left to the page (a paste comes as its own event).
 */
import type { TerminalKey, TerminalMods } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'

const ALONE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'Dead'])
/** The shortcuts the system keeps: copy and paste with the command key. */
const KEPT = new Set(['KeyC', 'KeyV'])

const graphemes = new Intl.Segmenter()

/** The characters a person sees in `text`, a character made of several code points as one. */
export function charsOf(text: string): string[] {
  return Array.from(graphemes.segment(text), (part) => part.segment)
}

const NO_MODS: TerminalMods = { shift: false, ctrl: false, alt: false, meta: false }

/** The key an event is, or null for one the terminal is not sent. */
export function keyOf(event: KeyboardEvent): TerminalKey | null {
  if (ALONE.has(event.key) || event.nativeEvent.isComposing) return null
  if (event.metaKey && KEPT.has(event.code)) return null
  return {
    type: 'key',
    code: event.code,
    text: charsOf(event.key).length === 1 ? event.key : null,
    mods: { shift: event.shiftKey, ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey },
  }
}

/** A key pressed by a button: `code` with no modifier, typing `text` where it types. */
export function pressed(code: string, text: string | null = null): TerminalKey {
  return { type: 'key', code, text, mods: NO_MODS }
}
