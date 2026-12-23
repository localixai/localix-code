/**
 * A tab's loads as Chrome tells them (`webNavigation`): one that begins, its document there to be
 * read, or the error page Chrome shows instead. Waited for by event with a bound, never asked on a
 * period, and watched from before the act that may start one, so that none is missed. A tab a page
 * opened is met later, its navigation often committed already: what Chrome says of the tab tells
 * that a load is on its way, and a script put into the page that its document came before. A page
 * Chrome runs no script in may tell neither, so it is given a moment and taken as it is. A document
 * is there once it is parsed: its pictures, adverts and trackers may take as long as they like. A
 * tab closed meanwhile ends the wait at once.
 */
import { chromeInjector } from './probe-link.ts'

/** The longest a page's document is waited for: past it the page is used as it is. */
const LOAD_MS = 15_000

/** How long a load is given to begin (one an action started, or any where the page itself cannot
 *  be asked) before the page is taken as it is. */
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
  /** Until a load that began, or begins within `startMs`, has its document; `before` when one was
   *  on its way before the watch. */
  readonly end: (startMs: number, before?: boolean) => Promise<Load>
  /** Whether a load began since the watch did, or does within `ms`. */
  readonly begins: (ms: number) => Promise<boolean>
  /** No more is heard, and what still waits ends. */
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
  let begun = false
  let stopped = false
  let parsed = false
  let gone = false
  let failed: string | null = null
  const here = (): boolean => gone || !moved || parsed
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
    begun = true
    parsed = false
    failed = null
  })
  const came = mine(() => (parsed = true))
  const errored = mine(({ error = '' }) => {
    parsed = true
    if (error === ABORTED) moved = false
    else failed = error
  })
  // A page brought back whole from Chrome's cache tells no document of its own, only its end.
  const updated = (id: number, change: { readonly status?: chrome.tabs.TabStatus }): void => {
    if (id === tab && change.status && DONE[change.status]) now(() => (parsed = true))
  }
  const removed = (id: number): void => {
    if (id === tab) now(() => (gone = true))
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
        if (stopped || is()) end()
      }
      const timer = setTimeout(end, ms)
      waiting.add(look)
      look()
    })

  return {
    end: async (startMs, before = false) => {
      moved ||= before
      await until(() => moved || gone, startMs)
      if (moved) await until(here, LOAD_MS)
      return { moved, here: here(), failed }
    },
    begins: async (ms) => {
      await until(() => begun || gone, ms)
      return begun
    },
    stop: () => {
      for (const event of events.went) event.removeListener(went)
      events.came.removeListener(came)
      events.failed.removeListener(errored)
      chrome.tabs.onUpdated.removeListener(updated)
      chrome.tabs.onRemoved.removeListener(removed)
      now(() => (stopped = true))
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

/** Whether a tab still loading is on its way to a page, or shows one: it is not the blank one a new
 *  tab begins with, which may go nowhere. */
const going = ({ pendingUrl, url = '' }: chrome.tabs.Tab): boolean =>
  pendingUrl !== undefined || !/^(about:blank)?$/.test(url)

/** Runs in the tab, once its document is parsed: whether it is a page, not the blank one before. */
const isPage = (): boolean => location.href !== 'about:blank'

/** Chrome's refusals to run a script in the page a tab shows, by its rules: its own pages, the
 *  extensions' store, a page kept from extensions, its error page. Any other (the page went as it
 *  was asked) says nothing of the next one. */
const RULED = /^Cannot access |cannot be scripted|is showing error page/

/** Whether Chrome, refusing with `error`, will never run a script in the page tab `tab` shows: a
 *  tab still on its way was refused for the page it leaves. */
async function closed(tab: number, error: unknown): Promise<boolean> {
  if (!RULED.test(error instanceof Error ? error.message : String(error))) return false
  const now = await chrome.tabs.get(tab).catch(() => null)
  return now !== null && now.pendingUrl === undefined && going(now)
}

/** Until the page tab `tab` shows is parsed, by a script put into it, which Chrome runs no sooner;
 *  `closed` where it runs none in that page. Never, in a tab with no page yet. */
const parsedIn = (tab: number): Promise<'parsed' | 'closed'> =>
  new Promise((done) => {
    chromeInjector.run({ tab }, isPage, []).then(
      (page) => {
        if (page === true) done('parsed')
      },
      async (error: unknown) => {
        if (await closed(tab, error)) done('closed')
      },
    )
  })

/** Until tab `tab`, made a moment ago, has its document: at once when it has. */
export async function loadedTab(tab: number): Promise<void> {
  const load = watchLoad(tab)
  try {
    const now = await chrome.tabs.get(tab).catch(() => null)
    if (now === null || DONE[now.status ?? 'complete']) return
    const whole = load.end(START_MS, going(now))
    if ((await Promise.race([whole, parsedIn(tab)])) !== 'closed') return
    // Its document may have come before the watch, and nothing will tell: only another load is
    // worth more than a moment.
    if ((await Promise.race([whole, load.begins(START_MS)])) === true) await whole
  } finally {
    load.stop()
  }
}
