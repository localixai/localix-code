/**
 * A tab's loads as Chrome tells them (`tabs.onUpdated`'s `status`), waited for by event with a
 * bound, never asked on a period: a load that starts, and one that completes. A tab closed
 * meanwhile ends the wait at once.
 */

/** The longest a page's load is waited for: past it the page is used as it is. */
const LOAD_MS = 15_000

/** How long a load an action started is given to begin before the page is taken as it is. */
export const START_MS = 2000

type Updated = Parameters<Parameters<typeof chrome.tabs.onUpdated.addListener>[0]>[1]

/** What ends a wait before it began. */
const unbegun = (_reached: boolean): void => {}

/** A wait for a tab's `status`: its answer, and how it is ended early. */
interface Waiter {
  readonly done: Promise<boolean>
  readonly end: (reached: boolean) => void
}

/** Whether tab `tab` reaches `status` within `ms`. */
function waiter(tab: number, status: 'loading' | 'complete', ms: number): Waiter {
  let end: (reached: boolean) => void = unbegun
  const done = new Promise<boolean>((resolve) => {
    const updated = (id: number, change: Updated) => {
      if (id === tab && change.status === status) end(true)
    }
    const removed = (id: number) => {
      if (id === tab) end(false)
    }
    const timer = setTimeout(() => end(false), ms)
    end = (reached) => {
      clearTimeout(timer)
      chrome.tabs.onUpdated.removeListener(updated)
      chrome.tabs.onRemoved.removeListener(removed)
      resolve(reached)
    }
    chrome.tabs.onUpdated.addListener(updated)
    chrome.tabs.onRemoved.addListener(removed)
  })
  return { done, end: (reached) => end(reached) }
}

const statusOf = async (tab: number): Promise<string | undefined> =>
  (await chrome.tabs.get(tab).catch(() => undefined))?.status

/** Until tab `tab` has loaded, at most `ms`: false when it is still loading or gone. */
export async function loaded(tab: number, ms: number = LOAD_MS): Promise<boolean> {
  const complete = waiter(tab, 'complete', ms)
  const status = await statusOf(tab)
  if (status === 'complete' || status === undefined) complete.end(status === 'complete')
  return complete.done
}

/** `start` (which may move the tab), then its load followed: a load that starts within
 *  `startMs` is waited for until complete. True when the tab ended loaded. */
export async function followed(
  tab: number,
  start: () => Promise<unknown>,
  startMs: number,
): Promise<boolean> {
  const starting = waiter(tab, 'loading', startMs)
  try {
    await start()
  } catch (error) {
    starting.end(false)
    throw error
  }
  if ((await statusOf(tab)) === 'loading') starting.end(true)
  if (!(await starting.done)) return true
  return loaded(tab)
}

/** After an act: the load it started followed, when the page said it is leaving
 *  (`navigating`) or the tab is loading already. */
export async function settledLoad(tab: number, navigating: boolean): Promise<void> {
  if ((await statusOf(tab)) === 'loading') {
    await loaded(tab)
    return
  }
  if (!navigating) return
  const starting = waiter(tab, 'loading', START_MS)
  if ((await statusOf(tab)) === 'loading') starting.end(true)
  if (await starting.done) await loaded(tab)
}
