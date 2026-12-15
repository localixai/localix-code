/**
 * What a phone's own keyboard typed, as the keys a terminal takes. A soft keyboard rarely says
 * which key was pressed: it edits a text field, a word at a time, and may correct what it typed.
 * So the terminal keeps a hidden field and reads each change as the difference between the text
 * before and after it: each character taken away is a Backspace, what is added is typed, a new
 * line is Enter. The field starts with `GUARD`, so a Backspace on an empty line still edits it (a
 * keyboard sends nothing for a Backspace with nothing to take away). A modifier held on the key
 * bar applies to the next key typed, then lets go.
 */
import type { TerminalKey, TerminalMods } from '@localix-code/contracts'

import { charsOf, pressed } from '../controls/terminal-keys.ts'

/** What the hidden field holds with nothing typed: two characters to take away. */
export const GUARD = '  '

/** The modifiers the key bar can hold for the next key. */
export interface Held {
  readonly ctrl: boolean
  readonly alt: boolean
}

export const NONE_HELD: Held = { ctrl: false, alt: false }

/** Where a character is on a US keyboard, for a key typed with a modifier held. */
const CODES: { readonly [char: string]: string } = {
  ' ': 'Space',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  '-': 'Minus',
  '=': 'Equal',
  '/': 'Slash',
  '.': 'Period',
  ',': 'Comma',
  ';': 'Semicolon',
  "'": 'Quote',
  '`': 'Backquote',
}

function codeOf(char: string): string | null {
  if (/^[a-z]$/i.test(char)) return `Key${char.toUpperCase()}`
  if (/^[0-9]$/.test(char)) return `Digit${char}`
  return CODES[char] ?? null
}

/** `char` typed with what is held: a key by its place, or plain text when nothing is held. */
export function heldKey(char: string, held: Held): TerminalKey {
  const code = held.ctrl || held.alt ? codeOf(char) : null
  if (code === null) return { type: 'text', text: char }
  const mods: TerminalMods = { shift: false, ctrl: held.ctrl, alt: held.alt, meta: false }
  // The bar's Alt is held to send Meta: there is no layout character it would type instead.
  return { type: 'key', code, text: char.toLowerCase(), mods, optionMeta: held.alt }
}

/** The keys that turn `before` into `after`, the first of them with what was held. */
export function typedBetween(before: string, after: string, held: Held): TerminalKey[] {
  const was = charsOf(before)
  const now = charsOf(after)
  let same = 0
  while (same < was.length && same < now.length && was[same] === now[same]) same += 1
  const keys: TerminalKey[] = []
  for (let gone = was.length - same; gone > 0; gone -= 1) keys.push(pressed('Backspace'))
  let text = ''
  const flush = () => {
    if (text !== '') keys.push({ type: 'text', text })
    text = ''
  }
  for (const char of now.slice(same)) {
    const first = keys.length === 0 && text === ''
    if (char === '\n') {
      flush()
      keys.push(pressed('Enter', '\r'))
    } else if (first && (held.ctrl || held.alt)) keys.push(heldKey(char, held))
    else text += char
  }
  flush()
  return keys
}
