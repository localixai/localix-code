/**
 * Whether the person chose to set up later: Skip on the first screen keeps it, so the app opens
 * on the page that says no server is here yet, not on the question again. A server added clears
 * the question altogether (the chat opens), so nothing has to forget this.
 */
const KEY = 'setup.later'

/** Whether Skip was chosen on this phone. */
export function choseLater(storage: Pick<Storage, 'getItem'>): boolean {
  return storage.getItem(KEY) === '1'
}

/** Keeps that Skip was chosen. */
export function keepLater(storage: Pick<Storage, 'setItem'>): void {
  storage.setItem(KEY, '1')
}
