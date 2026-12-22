/**
 * A tab's loads as Chrome tells them (`webNavigation`): one that begins, its document there to be
 * read, or the error page Chrome shows instead. Waited for by event with a bound, never asked on a
 * period, and watched from before the act that may start one, so that none is missed. A document
 * is there once it is parsed: its pictures, adverts and trackers may take as long as they like. A
 * tab closed meanwhile ends the wait at once.
 */

/** The longest a page's document is waited for: past it the page is used as it is. */
const LOAD_MS = 15_000

/** How long a load an action started is given to begin before the page is taken as it is. */
export const START_MS = 2000

/** What came of a tab's loads since they were watched. */
export interface Load {
  /** Whether the tab went to another document. */
  readonly moved: boolean
  /** Whether that document is there to be read; false while it is still on its way. */
  readonly here: boolean
  /** Why Chrome shows its error page instead, by its own name for it. */
  readonly failed: string | null
}

/** Whether a tab of each status has all it will: its document whole, or none on its way. */
const DONE: Readonly<Record<chrome.tabs.TabStatus, boolean>> = {
  unloaded: true,
  loading: false,
  complete: true,
}

export interface LoadWatch {
  /** Until a load that began, or begins within `startMs`, has its document. */
  readonly end: (startMs: number) => Promise<Load>
  readonly stop: () => void
}

/** What every one of Chrome's navigation events says, and why one did not load. */
interface Told {
  readonly tabId: number
  readonly frameId: number
  readonly error?: string
}

/** A navigation event by what its listener hears: Chrome's types give its filters in its place. */
interface NavigationEvent {
  readonly addListener: (heard: (told: Told) => void) => void
  readonly removeListener: (heard: (told: Told) => void) => void
}

/** The events a load is followed by. */
const navigation = () => {
  const { onBeforeNavigate, onCommitted, onDOMContentLoaded, onErrorOccurred } =
    chrome.webNavigation as unknown as Readonly<
      Record<
        'onBeforeNavigate' | 'onCommitted' | 'onDOMContentLoaded' | 'onErrorOccurred',
        NavigationEvent
      >
    >
  return {
    went: [onBeforeNavigate, onCommitted],
    came: onDOMContentLoaded,
    failed: onErrorOccurred,
  }
}

/** A navigation given up: another took its place, or it came to be a download. */
const ABORTED = 'net::ERR_ABORTED'

/** Follows the loads of tab `tab` from now until `stop`. */
export function watchLoad(tab: number): LoadWatch {
  let moved = false
  let here = true
  let failed: string | null = null
  const waiting = new Set<() => void>()
  const now = (change: () => void): void => {
    change()
    for (const look of waiting) look()
  }
  const mine = (work: (told: Told) => void) => (told: Told) => {
    if (told.tabId === tab && told.frameId === 0) now(() => work(told))
  }
  const went = mine(() => {
    moved = true
    here = false
    failed = null
  })
  const came = mine(() => (here = true))
  const errored = mine(({ error = '' }) => {
    here = true
    if (error === ABORTED) moved = false
    else failed = error
  })
  // A page brought back whole from Chrome's cache tells no document of its own, only its end.
  const updated = (id: number, change: { readonly status?: chrome.tabs.TabStatus }): void => {
    if (id === tab && change.status && DONE[change.status]) now(() => (here = true))
  }
  const removed = (id: number): void => {
    if (id === tab) now(() => (here = true))
  }
  const events = navigation()
  for (const event of events.went) event.addListener(went)
  events.came.addListener(came)
  events.failed.addListener(errored)
  chrome.tabs.onUpdated.addListener(updated)
  chrome.tabs.onRemoved.addListener(removed)

  /** Until `is` holds, at most `ms`. */
  const until = (is: () => boolean, ms: number): Promise<void> =>
    new Promise((done) => {
      const end = (): void => {
        clearTimeout(timer)
        waiting.delete(look)
        done()
      }
      const look = (): void => {
        if (is()) end()
      }
      const timer = setTimeout(end, ms)
      waiting.add(look)
      look()
    })

  return {
    end: async (startMs) => {
      await until(() => moved, startMs)
      if (moved) await until(() => here, LOAD_MS)
      return { moved, here, failed }
    },
    stop: () => {
      for (const event of events.went) event.removeListener(went)
      events.came.removeListener(came)
      events.failed.removeListener(errored)
      chrome.tabs.onUpdated.removeListener(updated)
      chrome.tabs.onRemoved.removeListener(removed)
      waiting.clear()
    },
  }
}

/** `start` (which may move the tab), then the load it began followed. */
export async function followed(tab: number, start: () => Promise<unknown>): Promise<Load> {
  const load = watchLoad(tab)
  try {
    await start()
    return await load.end(START_MS)
  } finally {
    load.stop()
  }
}

/** Until tab `tab`, made a moment ago, has its document: at once when it has. */
export async function loadedTab(tab: number): Promise<void> {
  const load = watchLoad(tab)
  try {
    const now = await chrome.tabs.get(tab).catch(() => null)
    if (now === null || DONE[now.status ?? 'complete']) return
    await load.end(START_MS)
  } finally {
    load.stop()
  }
}
