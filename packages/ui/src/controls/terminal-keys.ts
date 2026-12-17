/**
 * What a person types into a terminal drawn on a page, as the key events the daemon encodes for
 * its program (`TerminalKey`): a key by its place on the keyboard (`KeyboardEvent.code`) with what
 * it types and the modifiers held. A modifier pressed alone types nothing, and the system's own
 * copy and paste shortcuts are left to the page (a paste comes as its own event), and the chords
 * the system's menus answer (⌃⌘F and the rest) are left to the window's menu.
 */
import type { TerminalKey, TerminalMods } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'

import { preferences } from '../lib/preferences.ts'
import { onMac } from '../workspace/keys.ts'

const ALONE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'Dead'])
/** The shortcuts the system keeps: copy and paste with the command key. */
const KEPT = new Set(['KeyC', 'KeyV'])
/** Printable single-byte ASCII: grapheme count equals `.length` with no Segmenter cost. */
const PLAIN_ASCII = /^[\x20-\x7e]*$/

/** Whether `event` is a copy chord: ⌘C on a Mac, or Ctrl+Shift+C on any platform. */
export function isCopyChord(event: Chord, mac: boolean): boolean {
  if (event.code !== 'KeyC' || event.alt) return false
  if (mac && event.meta && !event.ctrl && !event.shift) return true
  return event.ctrl && event.shift && !event.meta
}

/** Whether `event` is a paste chord: ⌘V on a Mac, or Ctrl+Shift+V on any platform. */
export function isPasteChord(event: Chord, mac: boolean): boolean {
  if (event.code !== 'KeyV' || event.alt) return false
  if (mac && event.meta && !event.ctrl && !event.shift) return true
  return event.ctrl && event.shift && !event.meta
}

/** Reads `event` into a plain `Chord` shape. */
const chordOfEvent = (event: KeyboardEvent): Chord => ({
  code: event.code,
  meta: event.metaKey,
  ctrl: event.ctrlKey,
  alt: event.altKey,
  shift: event.shiftKey,
})

/** Whether `chord` is plain Ctrl+C on a non-Mac while text is selected. */
const isSelectionCtrlC = (chord: Chord, mac: boolean, selected: boolean): boolean =>
  !mac &&
  selected &&
  chord.code === 'KeyC' &&
  chord.ctrl &&
  !chord.shift &&
  !chord.alt &&
  !chord.meta

/** Whether `chord` is ⌘A on a Mac (select all visible terminal text). */
const isSelectAllChord = (chord: Chord, mac: boolean): boolean =>
  mac && chord.code === 'KeyA' && chord.meta && !chord.ctrl && !chord.alt && !chord.shift

/**
 * Handles Ctrl+Shift+C/V (all platforms), non-Mac Ctrl+C while text is selected, and Mac ⌘A
 * select-all. Returns true when consumed and must not reach the terminal program.
 */
export function handleClipboardShortcut(
  event: KeyboardEvent,
  hands: {
    readonly selected: boolean
    readonly copy: () => string | null
    readonly paste: (() => void) | null
    readonly selectAll?: () => boolean
  },
): boolean {
  const mac = onMac()
  const chord = chordOfEvent(event)
  if (isSelectAllChord(chord, mac) && hands.selectAll !== undefined) {
    event.preventDefault()
    hands.selectAll()
    return true
  }
  const ctrlCopy = isSelectionCtrlC(chord, mac, hands.selected)
  if ((isCopyChord(chord, mac) && chord.ctrl) || ctrlCopy) {
    if (hands.copy() !== null) {
      event.preventDefault()
      if (ctrlCopy) window.getSelection()?.removeAllRanges()
    }
    return true
  }
  if (isPasteChord(chord, mac) && chord.ctrl && hands.paste !== null) {
    event.preventDefault()
    hands.paste()
    return true
  }
  return false
}

/** A chord as it was pressed: the key's place and the modifiers held. */
interface Chord {
  readonly code: string
  readonly meta: boolean
  readonly ctrl: boolean
  readonly alt: boolean
  readonly shift: boolean
}

/** The chords the system's own menus answer on a Mac: Enter Full Screen (⌃⌘F), Quit, Hide, Hide
 *  Others (⌥⌘H), Minimize and the next window. Each `code` and the modifiers it is held with. */
const SYSTEM: readonly (readonly [string, 'meta' | 'meta+ctrl' | 'meta+alt'])[] = [
  ['KeyF', 'meta+ctrl'],
  ['KeyQ', 'meta'],
  ['KeyH', 'meta'],
  ['KeyH', 'meta+alt'],
  ['KeyM', 'meta'],
  ['Backquote', 'meta'],
]

/** Which of the held modifiers a chord is, as `SYSTEM` names them; null for any other mix. */
function held(chord: Chord): string | null {
  if (!chord.meta || chord.shift) return null
  if (chord.ctrl && !chord.alt) return 'meta+ctrl'
  if (chord.alt && !chord.ctrl) return 'meta+alt'
  return chord.ctrl || chord.alt ? null : 'meta'
}

/** Whether the system's menu answers `chord` (on a Mac): it is never typed into a terminal, so a
 *  key a menu owns reaches the menu and every other key still reaches the program. */
export function systemOwns(chord: Chord, mac: boolean): boolean {
  const mods = held(chord)
  return mac && SYSTEM.some(([code, with_]) => code === chord.code && with_ === mods)
}

const graphemes = new Intl.Segmenter()

/** The characters a person sees in `text`, a character made of several code points as one. */
export function charsOf(text: string): string[] {
  if (PLAIN_ASCII.test(text)) return text.split('')
  return Array.from(graphemes.segment(text), (part) => part.segment)
}

/** How many visual characters `text` spans; avoids allocating an array for plain ASCII runs. */
export function charCount(text: string): number {
  if (PLAIN_ASCII.test(text)) return text.length
  let count = 0
  for (const _ of graphemes.segment(text)) count += 1
  return count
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

/** The side of the Option key last pressed: a key's own event does not say which is held. */
let optionSide: 'AltLeft' | 'AltRight' = 'AltLeft'

const META_SIDES = {
  off: [],
  left: ['AltLeft'],
  right: ['AltRight'],
  both: ['AltLeft', 'AltRight'],
} as const satisfies Record<string, readonly string[]>

/**
 * Whether the Option held is Meta: on a Mac, as Settings says for that side; elsewhere Alt is
 * always Meta, as it types no characters of its own.
 */
export function optionIsMeta(
  alt: boolean,
  side: 'AltLeft' | 'AltRight',
  set: keyof typeof META_SIDES,
  mac: boolean,
): boolean {
  if (!alt) return false
  return mac ? (META_SIDES[set] as readonly string[]).includes(side) : true
}

/** Standard macOS terminal line-editing bindings: ⌘⌫ clears the line (Ctrl+U), ⌘←/→ jump to line
 *  start/end (Ctrl+A / Ctrl+E). */
const MAC_LINE_KEYS: Readonly<Record<string, string>> = {
  Backspace: 'KeyU',
  ArrowLeft: 'KeyA',
  ArrowRight: 'KeyE',
}

function macLineKey(event: KeyboardEvent, mac: boolean): TerminalKey | null {
  if (!mac || !event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null
  const code = MAC_LINE_KEYS[event.code] ?? MAC_LINE_KEYS[event.key]
  if (code === undefined) return null
  return {
    type: 'key',
    code,
    text: null,
    mods: { shift: false, ctrl: true, alt: false, meta: false },
    optionMeta: false,
  }
}

const isKeptClipboard = (event: KeyboardEvent): boolean =>
  KEPT.has(event.code) &&
  (event.metaKey || (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey))

/** The key an event is, or null for one the terminal is not sent. */
export function keyOf(event: KeyboardEvent): TerminalKey | null {
  if (event.code === 'AltLeft' || event.code === 'AltRight') optionSide = event.code
  if (ALONE.has(event.key) || event.nativeEvent.isComposing || isKeptClipboard(event)) return null
  const mac = onMac()
  const mapped = macLineKey(event, mac)
  if (mapped !== null) return mapped
  if (systemOwns(chordOfEvent(event), mac)) return null
  const code = placeOf(event.key, event.code)
  if (code === null) return null
  return {
    type: 'key',
    code,
    text: charsOf(event.key).length === 1 ? event.key : null,
    mods: { shift: event.shiftKey, ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey },
    optionMeta: optionIsMeta(event.altKey, optionSide, preferences().optionMeta, mac),
  }
}

/** A key pressed by a button: `code` with no modifier, typing `text` where it types. */
export function pressed(code: string, text: string | null = null): TerminalKey {
  return { type: 'key', code, text, mods: NO_MODS, optionMeta: false }
}
