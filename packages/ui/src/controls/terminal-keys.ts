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

/**
 * The keys a keyboard names that type no text of their own; their name is their place on the
 * keyboard too (`KeyboardEvent.key` and `code` agree).
 */
export const NAMED_KEYS: ReadonlySet<string> = new Set([
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Insert',
])

/**
 * The key's place. A phone's on-screen keyboard says what a key is (`key`) and leaves its place
 * (`code`) empty; the daemon reads a key by its place, so it is told from the name, or from the
 * letter or digit a key types.
 */
export function placeOf(key: string, code: string): string | null {
  if (code !== '') return code
  if (NAMED_KEYS.has(key)) return key
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`
  if (/^[0-9]$/.test(key)) return `Digit${key}`
  if (key === ' ') return 'Space'
  return null
}

/** The key an event is, or null for one the terminal is not sent. */
export function keyOf(event: KeyboardEvent): TerminalKey | null {
  if (ALONE.has(event.key) || event.nativeEvent.isComposing) return null
  if (event.metaKey && KEPT.has(event.code)) return null
  const code = placeOf(event.key, event.code)
  if (code === null) return null
  return {
    type: 'key',
    code,
    text: charsOf(event.key).length === 1 ? event.key : null,
    mods: { shift: event.shiftKey, ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey },
  }
}

/** A key pressed by a button: `code` with no modifier, typing `text` where it types. */
export function pressed(code: string, text: string | null = null): TerminalKey {
  return { type: 'key', code, text, mods: NO_MODS }
}
