/**
 * The marks of the shelf while it is open (`shelf.tsx`): each keeps its place for as long, whatever its session comes to, so that neither a mark nor the chat
 * beside it goes from under the hand. One whose session has nothing more to say stays, at rest; one that comes meanwhile stands before the others. Folded, the
 * shelf has them as they are then.
 */
import { useRef } from 'react'

import type { ShelfItem } from './shelf-item.ts'
import { MOST } from './shelf-item.ts'

export interface Settled {
  readonly shown: readonly ShelfItem[]
  /** So many have come since it was opened. */
  readonly came: number
}

const resting = ({ id, name, says, led }: ShelfItem): ShelfItem => ({
  id,
  name,
  says,
  led,
  is: 'rests',
})

/** Those there are now, each in the place it had in `was`. */
export function settle(was: Settled, now: readonly ShelfItem[]): Settled {
  const kept = was.shown.map((item) => now.find(({ id }) => id === item.id) ?? resting(item))
  const room = Math.max(0, MOST - kept.length)
  const fresh = now.filter(({ id }) => kept.every((item) => item.id !== id)).slice(0, room)
  return { shown: [...fresh, ...kept], came: was.came + fresh.length }
}

/** The same, for as long as it is open; `but`: a session that stands elsewhere by now, at the call it is on. */
export function useSettled(
  now: readonly ShelfItem[],
  isOpen: boolean,
  but: string | null,
): Settled {
  const was = useRef<Settled | null>(null)
  if (!isOpen) {
    was.current = null
    return { shown: now, came: 0 }
  }
  const { shown, came } = was.current ?? { shown: now, came: 0 }
  was.current = settle({ shown: shown.filter(({ id }) => id !== but), came }, now)
  return was.current
}
