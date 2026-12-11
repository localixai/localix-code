/**
 * The workspace's keys, the desktop's chords for what a page can do (the desktop's one catalog,
 * `apps/desktop/src/browser/shortcuts/catalog.rs`, with its ids and chords). A key is matched by
 * its place on the keyboard (`code`), so any layout presses it as an English one does. Off a Mac,
 * ⌘ is Ctrl and ⌃ is Alt, so the desktop's ⌃⌘ pairs stay two keys. A browser keeps some of its own
 * (⌘W, ⇧⌘T, ⌘1…9 in a tab); in an installed app's window the page has them.
 */

export const WORKSPACE_KEYS = [
  { id: 'new-work-session', title: 'New Work Session', keys: 'cmd+alt+n' },
  { id: 'chat', title: 'Chat', keys: 'cmd+shift+k' },
  { id: 'new-terminal', title: 'New Terminal', keys: 'cmd+alt+t' },
  { id: 'show-terminal', title: 'Show Terminal', keys: 'ctrl+`' },
  { id: 'search', title: 'Search…', keys: 'cmd+p' },
  { id: 'find-tab', title: 'Search Sessions', keys: 'cmd+shift+a' },
  { id: 'switch-project', title: 'Switch Project…', keys: 'ctrl+cmd+p' },
  { id: 'tab-place', title: 'Show a Tab by Its Place', keys: 'cmd+digit' },
  { id: 'tab-last', title: 'Show Last Tab', keys: 'cmd+9' },
  { id: 'tab-next', title: 'Next Tab', keys: 'cmd+shift+]' },
  { id: 'tab-previous', title: 'Previous Tab', keys: 'cmd+shift+[' },
  { id: 'close-tab', title: 'Close Tab', keys: 'cmd+w' },
  { id: 'reopen-tab', title: 'Reopen Closed Tab', keys: 'cmd+shift+t' },
] as const

type Key = (typeof WORKSPACE_KEYS)[number]
export type WorkspaceKeyId = Key['id']

/** A key's press, as a keyboard event gives it. */
export interface Pressed {
  readonly code: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}

/** What a press asks: a key of the table, and for ⌘1…8 the tab's place from 0. */
export type KeyAsked =
  | { readonly id: Exclude<WorkspaceKeyId, 'tab-place'> }
  | { readonly id: 'tab-place'; readonly place: number }

const MODIFIERS = ['cmd', 'ctrl', 'alt', 'shift'] as const
type Modifier = (typeof MODIFIERS)[number]
type Held = 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'

const HELD: { readonly [M in Modifier]: (mac: boolean) => Held } = {
  cmd: (mac) => (mac ? 'metaKey' : 'ctrlKey'),
  ctrl: (mac) => (mac ? 'ctrlKey' : 'altKey'),
  alt: () => 'altKey',
  shift: () => 'shiftKey',
}

const CODES: Readonly<Record<string, string>> = {
  '`': 'Backquote',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
}

/** The key's places a chord's last part names: `digit` is 1…8. */
function codesOf(part: string): readonly string[] {
  if (part === 'digit') return [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Digit${n}`)
  if (/^\d$/.test(part)) return [`Digit${part}`]
  if (/^[a-z]$/.test(part)) return [`Key${part.toUpperCase()}`]
  return CODES[part] === undefined ? [] : [CODES[part]]
}

/** Whether `pressed` is the chord `keys` (`cmd+shift+v`), on a Mac or off one. */
export function pressedIs(keys: string, pressed: Pressed, mac: boolean): boolean {
  const parts = keys.split('+')
  const last = parts.at(-1) ?? ''
  if (!codesOf(last).includes(pressed.code)) return false
  const wanted = new Set(
    parts.filter((part): part is Modifier => (MODIFIERS as readonly string[]).includes(part)),
  )
  const needed = new Set([...wanted].map((modifier) => HELD[modifier](mac)))
  const all: readonly Held[] = ['metaKey', 'ctrlKey', 'altKey', 'shiftKey']
  return all.every((held) => pressed[held] === needed.has(held))
}

/** The workspace key `pressed` is, or null. */
export function keyOf(pressed: Pressed, mac: boolean): KeyAsked | null {
  const key = WORKSPACE_KEYS.find((each) => pressedIs(each.keys, pressed, mac))
  if (key === undefined) return null
  if (key.id === 'tab-place') return { id: 'tab-place', place: Number(pressed.code.slice(5)) - 1 }
  return { id: key.id }
}

/** Whether this page runs on a Mac, where ⌘ is the command key. */
export const onMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')
