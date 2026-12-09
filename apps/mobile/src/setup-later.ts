/**
 * Whether the person chose to set up later: Skip on the first screen keeps it, so the app opens
 * as it would with a server, offering the same two places in its new chat, not on the question
 * again. A place chosen there forgets the Skip and opens the first screen on that place's step,
 * once; a server added opens the chat on it.
 */
const KEY = 'setup.later'
const PLACE = 'setup.place'

/** The two places a server can be, each a step of the first screen. */
export type Place = 'phone' | 'form'

/** Whether Skip was chosen on this phone. */
export function choseLater(storage: Pick<Storage, 'getItem'>): boolean {
  return storage.getItem(KEY) === '1'
}

/** Keeps that Skip was chosen. */
export function keepLater(storage: Pick<Storage, 'setItem'>): void {
  storage.setItem(KEY, '1')
}

/** Forgets that Skip was chosen and opens the first screen on `place`'s step. */
export function choosePlace(storage: Pick<Storage, 'removeItem' | 'setItem'>, place: Place): void {
  storage.removeItem(KEY)
  storage.setItem(PLACE, place)
}

/** The place chosen in the chat with no server, taken once: the first screen opens on it. */
export function takePlace(storage: Pick<Storage, 'getItem' | 'removeItem'>): Place | null {
  const place = storage.getItem(PLACE)
  storage.removeItem(PLACE)
  return place === 'phone' || place === 'form' ? place : null
}
