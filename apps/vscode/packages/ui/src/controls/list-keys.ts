/**
 * Keyboard movement through a list whose focus stays elsewhere (the composer's popup, a menu's
 * panel): arrows move the active entry and wrap, Home and End jump, Enter or Tab picks, Escape
 * closes. Returns whether it used the key, so the caller can stop the event.
 */
import type { KeyboardEvent } from 'react'

export interface ListKeys {
  readonly count: number
  readonly active: number
  readonly setActive: (index: number) => void
  readonly pick: (index: number) => void
  readonly close: () => void
  /** Tab picks too (the composer's popup); a menu leaves Tab to move focus. */
  readonly tabPicks?: boolean
}

const wrap = (index: number, count: number): number => (index + count) % count

type Move = (keys: ListKeys) => void

const MOVES: Readonly<Record<string, Move>> = {
  ArrowDown: (keys) => keys.setActive(wrap(keys.active + 1, keys.count)),
  ArrowUp: (keys) => keys.setActive(wrap(keys.active - 1, keys.count)),
  Home: (keys) => keys.setActive(0),
  End: (keys) => keys.setActive(keys.count - 1),
  Enter: (keys) => keys.pick(keys.active),
  Escape: (keys) => keys.close(),
}

export function listKey(event: KeyboardEvent, keys: ListKeys): boolean {
  if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return false
  if (event.key === 'Escape') {
    keys.close()
    return true
  }
  if (keys.count === 0) return false
  if (event.key === 'Tab' && keys.tabPicks && !event.shiftKey) {
    keys.pick(keys.active)
    return true
  }
  if (event.key === 'Enter' && event.shiftKey) return false
  const move = MOVES[event.key]
  if (!move) return false
  move(keys)
  return true
}
