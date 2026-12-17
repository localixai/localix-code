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
  /** Entries that keys skip over (disabled items). */
  readonly disabled?: (index: number) => boolean
}

const wrap = (index: number, count: number): number => (index + count) % count

function findEnabled(keys: ListKeys, start: number, step: 1 | -1): number {
  const { count, disabled } = keys
  if (!disabled) return wrap(start, count)
  for (let offset = 0; offset < count; offset += 1) {
    const candidate = wrap(start + offset * step, count)
    if (!disabled(candidate)) return candidate
  }
  return keys.active
}

type Move = (keys: ListKeys) => void

const MOVES: Readonly<Record<string, Move>> = {
  ArrowDown: (keys) => keys.setActive(findEnabled(keys, keys.active + 1, 1)),
  ArrowUp: (keys) => keys.setActive(findEnabled(keys, keys.active - 1, -1)),
  Home: (keys) => keys.setActive(findEnabled(keys, 0, 1)),
  End: (keys) => keys.setActive(findEnabled(keys, keys.count - 1, -1)),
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
