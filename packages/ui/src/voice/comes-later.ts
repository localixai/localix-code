/**
 * Languages this page has asked for, which come by themselves: who left the steps before they were here is told as they are or did
 * not come (`voice-came.tsx`), and what was chosen is remembered until then. A step that is open says it itself.
 */
let chosen: readonly string[] = []
/** The packs of them that were on their way since: one that is not even that any more was taken away. */
const begun = new Set<string>()
/** What the person is still to hear: how it ended, or, where they were told that it did not come, that it did after all. */
let untold: Untold = null
type Untold = 'the end' | 'that it came' | null

/** What is left to tell once it stands so. On its way again after it had failed, how that ends is news. */
const LEFT = {
  coming: 'the end',
  failed: 'that it came',
  ready: null,
} as const satisfies Readonly<Record<string, Untold>>

/** They are on their way. */
export function comesLater(codes: readonly string[]): void {
  chosen = codes
  untold = 'the end'
  begun.clear()
}

/** Those packs are on their way by now. */
export function begins(packs: readonly string[]): void {
  for (const pack of packs) begun.add(pack)
}

/** Whether all of `packs` have been on their way since they were asked for. */
export const haveBegun = (packs: readonly string[]): boolean => packs.every((id) => begun.has(id))

/** The person has taken those languages away themselves: nobody waits for them. */
export function forgone(codes: readonly string[]): void {
  chosen = chosen.filter((code) => !codes.includes(code))
  if (chosen.length === 0) untold = null
}

/** The languages that were asked for and are not here yet. */
export const awaited = (): readonly string[] => chosen

/** They are here. */
export function came(): void {
  chosen = []
}

/** Whether it is to be told that it stands so by now; asked once, it is no more. */
export function takesTelling(at: keyof typeof LEFT): boolean {
  if (untold === null) return false
  const was = untold
  untold = LEFT[at]
  return at === 'ready' || (at === 'failed' && was === 'the end')
}
