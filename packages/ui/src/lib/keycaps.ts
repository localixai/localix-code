/**
 * The keys of the chat's own commands, as the extension contributes them
 * (`apps/vscode/extension/package.json`, `contributes.keybindings`; a test holds the two the same), and
 * how a binding reads as keycaps: on a Mac the modifier glyphs in the system's order ⌃ ⌥ ⇧ ⌘,
 * elsewhere their names, then the key. Pure.
 */

export interface Binding {
  readonly key: string
  readonly mac: string
}

/** The extension's keybindings by command. */
export const KEYBINDINGS: Readonly<Record<string, Binding>> = {
  'localix.focus': { key: 'ctrl+shift+alt+l', mac: 'ctrl+cmd+l' },
  'localix.addSelection': { key: 'ctrl+shift+alt+k', mac: 'ctrl+cmd+k' },
}

const MAC_GLYPHS: Readonly<Record<string, string>> = { ctrl: '⌃', alt: '⌥', shift: '⇧', cmd: '⌘' }
const NAMES: Readonly<Record<string, string>> = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  cmd: 'Win',
}
const ORDER = ['ctrl', 'alt', 'shift', 'cmd']

const keyName = (key: string): string =>
  key.length === 1 ? key.toUpperCase() : key[0]?.toUpperCase() + key.slice(1)

/** A binding as separate keycaps: `ctrl+cmd+k` on a Mac → `⌃` `⌘` `K`. */
export function keycaps(binding: Binding, mac: boolean): readonly string[] {
  const keys = (mac ? binding.mac : binding.key).toLowerCase().split('+')
  const mods = ORDER.filter((mod) => keys.includes(mod))
  const rest = keys.filter((key) => !ORDER.includes(key)).map(keyName)
  return [...mods.map((mod) => (mac ? MAC_GLYPHS[mod] : NAMES[mod]) ?? mod), ...rest]
}

/** Whether the page runs on a Mac, as the browser says. */
export const onMac = (): boolean =>
  typeof navigator !== 'undefined' &&
  /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
