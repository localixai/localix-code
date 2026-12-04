/**
 * How a command's keys (`KeyBinding`, the host's own) read as keycaps: on a Mac the modifier
 * glyphs in the system's order ⌃ ⌥ ⇧ ⌘, elsewhere their names, then the key. Pure.
 */
import type { KeyBinding } from '@localix-code/contracts'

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
export function keycaps(binding: KeyBinding, mac: boolean): readonly string[] {
  const keys = (mac ? binding.mac : binding.key).toLowerCase().split('+')
  const mods = ORDER.filter((mod) => keys.includes(mod))
  const rest = keys.filter((key) => !ORDER.includes(key)).map(keyName)
  return [...mods.map((mod) => (mac ? MAC_GLYPHS[mod] : NAMES[mod]) ?? mod), ...rest]
}

/** Whether the page runs on a Mac, as the browser says. */
export const onMac = (): boolean =>
  typeof navigator !== 'undefined' &&
  /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
