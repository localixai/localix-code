/**
 * The workspace's keys at the press and on the page: which shortcut a press is, by the chords in
 * effect (the person's, else the table's: `shortcuts.ts`), and a chord as a person reads it, whole
 * (`⌥⌘N`, `Ctrl+Alt+N`) or as keycaps. The table and the chord's grammar are `key-table.ts`.
 */
import { touchFirst } from '../lib/caret.ts'
import type { Held, Pressed, WorkspaceKeyId } from './key-table.ts'
import { codesOf, onMac, splitChord, WORKSPACE_KEYS } from './key-table.ts'
import type { Bindings } from './shortcuts.ts'
import { bindings } from './shortcuts.ts'

export type { Pressed, WorkspaceKeyId } from './key-table.ts'
export { onMac, WORKSPACE_KEYS } from './key-table.ts'

/** What a press asks: a key of the table, and for ⌘1…8 the tab's place from 0. */
export type KeyAsked =
  | { readonly id: Exclude<WorkspaceKeyId, 'tab-place'> }
  | { readonly id: 'tab-place'; readonly place: number }

const ALL_HELD: readonly Held[] = ['metaKey', 'ctrlKey', 'altKey', 'shiftKey']

/** Whether `pressed` is the chord `keys` (`cmd+shift+v`), on a Mac or off one. */
export function pressedIs(keys: string, pressed: Pressed, mac: boolean): boolean {
  const { held, key } = splitChord(keys, mac)
  if (!codesOf(key).includes(pressed.code)) return false
  return ALL_HELD.every((each) => pressed[each] === held.has(each))
}

/** The workspace key `pressed` is, by the chords `bound` (those in effect), or null. */
export function keyOf(
  pressed: Pressed,
  mac: boolean,
  bound: Bindings = bindings(),
): KeyAsked | null {
  for (const key of WORKSPACE_KEYS) {
    const keys = bound[key.id]
    if (keys === null || !pressedIs(keys, pressed, mac)) continue
    // A row of places (`digit`) is only ever the tab-place's: it asks the place pressed.
    if (keys.endsWith('+digit'))
      return { id: 'tab-place', place: Number(pressed.code.slice(5)) - 1 }
    return { id: key.id } as KeyAsked
  }
  return null
}

/** Each modifier as macOS draws it and as the others write it, in the order ⌃⌥⇧⌘. */
const WRITTEN: readonly (readonly [Held, string, string])[] = [
  ['ctrlKey', '⌃', 'Ctrl'],
  ['altKey', '⌥', 'Alt'],
  ['shiftKey', '⇧', 'Shift'],
  ['metaKey', '⌘', 'Meta'],
]

/** The keys a chord's last part is drawn as, where its letter would not say it. */
const NAMED: Readonly<Record<string, string>> = {
  digit: '1…8',
  enter: '↩',
  tab: '⇥',
  space: 'Space',
  backspace: '⌫',
  delete: '⌦',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
}

/** A chord's last part as its keycap reads. */
export const keyName = (part: string): string => NAMED[part] ?? part.toUpperCase()

/**
 * A chord as its keycaps: one for each modifier, in the order each system writes them (macOS
 * ⌃⌥⇧⌘, the others Ctrl, Alt, Shift), then the key; a row of places is one wide cap, `1…8`. A
 * part is read as the matcher reads it, so a cap says the key pressed (⌃ is Alt off a Mac).
 */
export function keyCaps(keys: string, mac: boolean): readonly string[] {
  const { held, key } = splitChord(keys, mac)
  const mods = WRITTEN.filter(([name]) => held.has(name)).map(([, glyph, word]) =>
    mac ? glyph : word,
  )
  return [...mods, keyName(key)]
}

/** A chord as a person reads it: `⌥⌘N` on a Mac, `Ctrl+Alt+N` elsewhere. */
export function keyLabel(keys: string, mac: boolean): string {
  return keyCaps(keys, mac).join(mac ? '' : '+')
}

/**
 * A chord as the words a place shows beside its action (a tooltip, a placeholder, a start row's
 * caps): empty on a touch screen, which has no keys to press, so no chord is offered there.
 */
export function chordWords(keys: string): string {
  return touchFirst() ? '' : keyLabel(keys, onMac())
}

/** The chord in effect for `id`, as a person reads it; empty when it has none or no keys. */
export function keyWords(id: WorkspaceKeyId): string {
  const keys = bindings()[id]
  return keys === null ? '' : chordWords(keys)
}

/** `label` with the chord in effect for `id` in brackets, as a control's tooltip says it. */
export function withKeys(label: string, id: WorkspaceKeyId): string {
  const shortcut = keyWords(id)
  return shortcut === '' ? label : `${label} (${shortcut})`
}

/** An action's name as the table writes it, the one wording every place that offers it uses. */
const keyTitle = (id: WorkspaceKeyId): string =>
  WORKSPACE_KEYS.find((key) => key.id === id)?.title ?? id

/** What a new chat in the project is called wherever it is offered. */
export const NEW_WORK_SESSION = keyTitle('new-work-session')
/** What opens a tab that offers the computer's devices, and new ones: it has no key of its own. */
export const NEW_DEVICE = 'Open Device…'
