/**
 * Languages this page has asked for, which come by themselves: who left the steps before they were here is told once, as they are or
 * did not come (`voice-came.tsx`), and what was chosen is remembered until then. A step that is open says it itself.
 */
let chosen: readonly string[] = []
let isUntold = false

/** They are on their way. */
export function comesLater(codes: readonly string[]): void {
  chosen = codes
  isUntold = true
}

/** The languages that were asked for and are not here yet. */
export const awaited = (): readonly string[] => chosen

/** They are here. */
export function came(): void {
  chosen = []
}

/** Whether the person is still to be told how it ended; asked once, it is no more. */
export function takesTelling(): boolean {
  const was = isUntold
  isUntold = false
  return was
}
