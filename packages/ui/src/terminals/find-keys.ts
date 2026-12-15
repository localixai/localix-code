/**
 * The keys of a terminal's find. On a Mac they are the system's: ⌘F opens the row, ⌘G finds the
 * next, ⇧⌘G the previous. Elsewhere Ctrl-F belongs to the program in the terminal (a shell moves
 * the cursor by it), so Ctrl-Shift-F opens the row and F3, Shift-F3 step through it.
 */

/** What a key asks of the find, if anything. */
export type FindKey = 'open' | 'next' | 'previous'

/** A key's press, as a keyboard event gives it. */
export interface FindPress {
  readonly code: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}

export function findKeyOf(press: FindPress, mac: boolean): FindKey | null {
  const step = press.shiftKey ? 'previous' : 'next'
  if (press.altKey) return null
  if (mac) {
    if (!press.metaKey || press.ctrlKey) return null
    if (press.code === 'KeyF') return press.shiftKey ? null : 'open'
    return press.code === 'KeyG' ? step : null
  }
  if (press.metaKey) return null
  if (press.code === 'KeyF') return press.ctrlKey && press.shiftKey ? 'open' : null
  return press.code === 'F3' && !press.ctrlKey ? step : null
}
