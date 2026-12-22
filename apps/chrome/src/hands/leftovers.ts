/**
 * The tabs a run of the extension's worker held as Chrome ended it: the debugger stays on them, with
 * its bar, and nobody would let them go. The worker writes down which it holds, in the session's
 * memory, and its next run lets go of those, never of the ones a panel holds, whose agent may be
 * in the middle of a press.
 */
import type { Debug } from './debug.ts'
import type { HeldTabs } from './held-tabs.ts'

const KEY = 'held-by-the-worker'

/** Where the list is kept: `chrome.storage.session`. */
export interface Kept {
  readonly get: (key: string) => Promise<Readonly<Record<string, unknown>>>
  readonly set: (items: Readonly<Record<string, unknown>>) => Promise<void>
}

/** Lets go of what the run before held, then writes down what this one does. */
export async function letGoOfLeftovers(
  held: Pick<HeldTabs, 'follow'>,
  { detach }: Pick<Debug, 'detach'>,
  kept: Kept,
): Promise<void> {
  const { [KEY]: left } = await kept.get(KEY)
  const tabs = Array.isArray(left) ? left.filter((tab) => typeof tab === 'number') : []
  // One that closed meanwhile is held by nobody.
  await Promise.all(tabs.map((tab) => detach(tab).catch(() => undefined)))
  held.follow((now) => void kept.set({ [KEY]: now }))
}
