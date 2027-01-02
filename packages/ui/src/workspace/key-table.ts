/**
 * The workspace's shortcuts and the grammar of a chord. The table is the one catalog of the former
 * Mac app (branch `archive/old-apps`, `apps/desktop/src/browser/shortcuts/catalog.rs`) cut to what
 * a page can do: its ids, titles, groups, order and default chords. A chord is written
 * `ctrl+alt+shift+cmd+key`; its key is read by its place on the keyboard (`code`), so any layout
 * presses it as an English one does. Off a Mac, ⌘ is Ctrl and ⌃ is Alt, so the ⌃⌘ pairs stay two
 * keys.
 */

export const WORKSPACE_KEYS = [
  { id: 'open-folder', title: 'Open Folder…', group: 'Project', keys: 'cmd+o' },
  { id: 'switch-project', title: 'Switch Project…', group: 'Project', keys: 'ctrl+cmd+p' },
  { id: 'close-project', title: 'Close Project', group: 'Project', keys: 'ctrl+cmd+w' },
  {
    id: 'tab-place',
    title: 'Show a Tab by Its Place',
    group: 'Tabs',
    keys: 'cmd+digit',
    kept: true,
  },
  { id: 'tab-last', title: 'Show Last Tab', group: 'Tabs', keys: 'cmd+9', kept: true },
  { id: 'tab-next', title: 'Next Tab', group: 'Tabs', keys: 'cmd+shift+]' },
  { id: 'tab-previous', title: 'Previous Tab', group: 'Tabs', keys: 'cmd+shift+[' },
  // A browser keeps ⌘N for its own new window: there the page opens one from the menu alone.
  { id: 'new-window', title: 'New Window', group: 'Tabs', keys: 'cmd+n', kept: true },
  { id: 'new-work-session', title: 'New Session', group: 'Tabs', keys: 'cmd+alt+n' },
  { id: 'new-terminal', title: 'New Terminal', group: 'Tabs', keys: 'cmd+alt+t' },
  { id: 'show-terminal', title: 'Show Terminal', group: 'Tabs', keys: 'ctrl+`' },
  { id: 'chat', title: 'Chat', group: 'Tabs', keys: 'cmd+shift+k' },
  { id: 'next-question', title: 'Next Question', group: 'Tabs', keys: 'ctrl+cmd+a' },
  { id: 'board', title: 'Board', group: 'Tabs', keys: 'cmd+shift+b' },
  { id: 'close-tab', title: 'Close Tab', group: 'Tabs', keys: 'cmd+w', kept: true },
  { id: 'reopen-tab', title: 'Reopen Closed Tab', group: 'Tabs', keys: 'cmd+shift+t', kept: true },
  { id: 'search', title: 'Search…', group: 'Tabs', keys: 'cmd+p' },
  { id: 'find-tab', title: 'Search Sessions', group: 'Tabs', keys: 'cmd+shift+a' },
  { id: 'split', title: 'Split View', group: 'Tabs', keys: 'cmd+shift+\\' },
  // The panes of the tab shown (docs/windows.md "The keyboard on panes"): the keys the Mac's
  // terminals split and move by; ⌃⌘ and an arrow is no key the system keeps for itself.
  { id: 'split-right', title: 'Split Right', group: 'Pane', keys: 'cmd+d' },
  { id: 'split-down', title: 'Split Down', group: 'Pane', keys: 'cmd+shift+d' },
  { id: 'pane-left', title: 'Select Pane Left', group: 'Pane', keys: 'alt+cmd+left', kept: true },
  {
    id: 'pane-right',
    title: 'Select Pane Right',
    group: 'Pane',
    keys: 'alt+cmd+right',
    kept: true,
  },
  { id: 'pane-up', title: 'Select Pane Above', group: 'Pane', keys: 'alt+cmd+up' },
  { id: 'pane-down', title: 'Select Pane Below', group: 'Pane', keys: 'alt+cmd+down' },
  { id: 'pane-next', title: 'Next Pane', group: 'Pane', keys: 'alt+cmd+]' },
  { id: 'pane-previous', title: 'Previous Pane', group: 'Pane', keys: 'alt+cmd+[' },
  { id: 'zoom', title: 'Zoom Pane', group: 'Pane', keys: 'cmd+shift+enter' },
  { id: 'resize-left', title: 'Move Divider Left', group: 'Pane', keys: 'ctrl+cmd+left' },
  { id: 'resize-right', title: 'Move Divider Right', group: 'Pane', keys: 'ctrl+cmd+right' },
  { id: 'resize-up', title: 'Move Divider Up', group: 'Pane', keys: 'ctrl+cmd+up' },
  { id: 'resize-down', title: 'Move Divider Down', group: 'Pane', keys: 'ctrl+cmd+down' },
  {
    id: 'resize-far-left',
    title: 'Move Divider Far Left',
    group: 'Pane',
    keys: 'ctrl+shift+cmd+left',
  },
  {
    id: 'resize-far-right',
    title: 'Move Divider Far Right',
    group: 'Pane',
    keys: 'ctrl+shift+cmd+right',
  },
  { id: 'resize-far-up', title: 'Move Divider Far Up', group: 'Pane', keys: 'ctrl+shift+cmd+up' },
  {
    id: 'resize-far-down',
    title: 'Move Divider Far Down',
    group: 'Pane',
    keys: 'ctrl+shift+cmd+down',
  },
  { id: 'equalize', title: 'Equalize Panes', group: 'Pane', keys: 'ctrl+cmd+=' },
  // No key of its own: Split View (⇧⌘\) does it in a tab of several panes.
  { id: 'pane-out', title: 'Move Pane to New Tab', group: 'Pane', keys: null },
  // Find in what holds the keys (a terminal, the chat), in the Edit menu where the system keeps it.
  { id: 'find-text', title: 'Find…', group: 'Edit', keys: 'cmd+f' },
  { id: 'find-next', title: 'Find Next', group: 'Edit', keys: 'cmd+g' },
  { id: 'find-previous', title: 'Find Previous', group: 'Edit', keys: 'cmd+shift+g' },
  { id: 'sidebar', title: 'Show or Hide the Sidebar', group: 'Window', keys: 'ctrl+cmd+s' },
  { id: 'events', title: 'Event Center', group: 'Window', keys: 'cmd+shift+e' },
  { id: 'history', title: 'Tab History', group: 'Window', keys: 'cmd+y', kept: true },
  // Every machine the window can reach, and the one it is on (`machines/machines-page.tsx`).
  { id: 'machines', title: 'Computers…', group: 'Window', keys: 'ctrl+cmd+m' },
  // The app's own window and process: the shell does these itself (a browser keeps both keys).
  { id: 'collapse', title: 'Minimize', group: 'Window', keys: 'cmd+m', kept: true },
  { id: 'settings', title: 'Settings…', group: 'Localix Code', keys: 'cmd+,' },
  // Pressed in any app: the system gives it to the shell, never to the page (`anywhere.ts`).
  {
    id: 'new-anywhere',
    title: 'New Session from Any App',
    group: 'Localix Code',
    keys: 'ctrl+alt+cmd+n',
    anywhere: true,
  },
  // The small window over any other app, while the person has that on (`small-window/switch.ts`).
  {
    id: 'open-small',
    title: 'Open in Small Window',
    group: 'Small Window',
    keys: 'alt+space',
    anywhere: true,
  },
  // The same with Shift is this app's own window, from any app and from the small one, with the chat it is at.
  {
    id: 'open-code',
    title: 'Open Localix Code',
    group: 'Small Window',
    keys: 'alt+shift+space',
    anywhere: true,
  },
  { id: 'quit', title: 'Quit Localix Code', group: 'Localix Code', keys: 'cmd+q', kept: true },
] as const

export type WorkspaceKey = (typeof WORKSPACE_KEYS)[number]
export type WorkspaceKeyId = WorkspaceKey['id']
/** The keys that work in any app. */
export type AnywhereKeyId = Extract<WorkspaceKey, { readonly anywhere: true }>['id']

/** Whether a browser tab takes this key before the page: an installed app's window has it. */
export const keptByTab = (key: WorkspaceKey): boolean => 'kept' in key && key.kept

/** Whether a key works in any app, by a shell that takes it from the system. */
export const isAnywhere = (
  key: WorkspaceKey,
): key is Extract<WorkspaceKey, { readonly anywhere: true }> => 'anywhere' in key && key.anywhere

/** Whether a shortcut is a row of places (its chord ends in `digit`): it records a digit only. */
export const isRow = (key: WorkspaceKey): boolean => key.keys?.endsWith('+digit') === true

/** A key's press, as a keyboard event gives it. */
export interface Pressed {
  readonly code: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}

const MODIFIERS = ['ctrl', 'alt', 'shift', 'cmd'] as const
type Modifier = (typeof MODIFIERS)[number]
export type Held = 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'

const HELD: { readonly [M in Modifier]: (mac: boolean) => Held } = {
  cmd: (mac) => (mac ? 'metaKey' : 'ctrlKey'),
  ctrl: (mac) => (mac ? 'ctrlKey' : 'altKey'),
  alt: () => 'altKey',
  shift: () => 'shiftKey',
}

const isModifier = (part: string): part is Modifier =>
  (MODIFIERS as readonly string[]).includes(part)

/** The keys other than letters and digits a chord may end in, by their place (`code`). */
const CODE_PARTS: Readonly<Record<string, string>> = {
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Backslash: '\\',
  Enter: 'enter',
  NumpadEnter: 'enter',
  Tab: 'tab',
  Space: 'space',
  Backspace: 'backspace',
  Delete: 'delete',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

const ROW = [1, 2, 3, 4, 5, 6, 7, 8] as const

/** The chord part a key's place is, or null: `KeyK` is `k`, `Digit3` is `3`, `Comma` is `,`. */
export function partOfCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit\d$/.test(code)) return code.slice(5)
  return CODE_PARTS[code] ?? null
}

/** The key's places a chord's last part names: `digit` is the row 1…8. */
export function codesOf(part: string): readonly string[] {
  if (part === 'digit') return ROW.map((n) => `Digit${n}`)
  if (/^\d$/.test(part)) return [`Digit${part}`]
  if (/^[a-z]$/.test(part)) return [`Key${part.toUpperCase()}`]
  return Object.keys(CODE_PARTS).filter((code) => CODE_PARTS[code] === part)
}

/** A chord's modifiers, as the keys held on this system, and its last part. */
export function splitChord(keys: string, mac: boolean) {
  const parts = keys.split('+')
  // `+` is no key of ours, so the last part is never empty unless the chord is.
  const key = parts.at(-1) ?? ''
  const held = new Set(
    parts
      .slice(0, -1)
      .filter(isModifier)
      .map((part) => HELD[part](mac)),
  )
  return { held, key }
}

/** Whether a chord is one this grammar reads: modifiers, then a key that has a place. */
export const isChord = (keys: string): boolean => {
  const parts = keys.split('+')
  return parts.slice(0, -1).every(isModifier) && codesOf(parts.at(-1) ?? '').length > 0
}

/** Each single chord a chord stands for, as `held|key`: a digit row is each of 1 to 8. */
function each(keys: string, mac: boolean): readonly string[] {
  const { held, key } = splitChord(keys, mac)
  const mods = [...held].toSorted().join('+')
  return key === 'digit' ? ROW.map((n) => `${mods}|${n}`) : [`${mods}|${key}`]
}

/** Whether two chords share a press on this system (a digit row covers 1 to 8). */
export const sameChord = (a: string, b: string, mac: boolean): boolean =>
  each(a, mac).some((one) => each(b, mac).includes(one))

/** Whether two chords are the same presses on this system (`alt+cmd+p` is `ctrl+cmd+p` off a Mac). */
export const equalChord = (a: string, b: string, mac: boolean): boolean =>
  each(a, mac).join() === each(b, mac).join()

/**
 * Whether this page runs on a Mac (or an iPhone or iPad), where ⌘ is the command key: the one
 * check every key and keycap asks, by the browser's platform, else its user agent.
 */
export const onMac = (
  browser: Pick<Navigator, 'platform' | 'userAgent'> | undefined = globalThis.navigator,
): boolean =>
  browser !== undefined && /mac|iphone|ipad/i.test(browser.platform || browser.userAgent)
