/**
 * The agent's hands in the window's own pages (TERM-136, the Mac's in-app browser): the shared
 * actions (`HandActs`) over this window's ports, one set per chat: its pages are that chat's page
 * documents (`page-tabs.ts`), each driven through the probe the shell puts into it
 * (`mac-page.ts`), an address followed to its load by the page's state, a picture taken by the
 * shell, cropped to an element the probe locates. A page is marked as worked in from where a call
 * reaches it, and the person's stop there ends the call, whatever it is at (`page-calls.ts`); a tab
 * the page opens meanwhile is the chat's too and is told in the answer (`pages-opened.ts`); the
 * page's own tools, steps and guide join the chat's `window` tool (`WindowHands`).
 */
import type { HandAction, Shot, Subject } from '@localix-code/hands'
import {
  answered,
  browserFields,
  description,
  HandActs,
  readRect,
  Reads,
} from '@localix-code/hands'
import type { WindowAct, WindowHands } from '@localix-code/runtime'
import type { DocsStore, WebPages } from '@localix-code/ui'

import type { PageProbes } from '../platform/port.ts'
import { macPage } from './mac-page.ts'
import type { PageCall } from './page-calls.ts'
import { PageCalls, STOPPED, untilStopped } from './page-calls.ts'
import { followLoad } from './page-load.ts'
import { PagesOpened } from './pages-opened.ts'
import type { PageTab } from './page-tabs.ts'
import { stateNow } from '../page-reader.ts'
import { PageTabs } from './page-tabs.ts'

/** The actions the pages answer, as the tool lists them. */
const ACTIONS: readonly HandAction[] = ['open', 'interact', 'steps', 'screenshot', 'close', 'guide']

/** What the window's hands are made of. */
export interface WindowPagesParts {
  readonly docs: DocsStore
  readonly pages: WebPages
  readonly probes: PageProbes
}

/** `url` loaded in page `tab`: started there when the page is not live yet, followed directly
 *  when the tab already opened at `url`, else moved there without ever waiting for `about:blank`.
 *  A page that shows a load tells that load's address while it goes to another site, so where a
 *  load on its way ends is known only at its end: it is loaded again unless it ended at `url`. */
async function go(
  parts: WindowPagesParts,
  tab: PageTab,
  url: string,
  stop: AbortSignal,
): Promise<boolean> {
  stop.throwIfAborted()
  const follow = (start: () => void) => followLoad(parts.pages, tab.id, start, { stop })
  const now = stateNow(parts.pages, tab.id)
  if (now === null) {
    parts.pages.open(tab.id, url)
    return (await follow(() => undefined)) !== null
  }
  if (now.url === url && !now.loading) return true
  if (now.url === url && now.epoch === null) {
    return (await follow(() => undefined)) !== null
  }
  if (now.loading && now.url !== 'about:blank') {
    await follow(() => undefined)
    const then = stateNow(parts.pages, tab.id)
    if (then?.url === url && !then.loading) return true
  }
  const state = await follow(() => parts.pages.go(tab.id, { url }))
  return state !== null
}

/** A picture of `tab`, of the element its subject names when it names one. */
async function shoot(
  parts: WindowPagesParts,
  tab: PageTab,
  { selector, epoch }: Subject,
  stop: AbortSignal,
): Promise<Shot> {
  stop.throwIfAborted()
  const rect =
    selector === null
      ? null
      : readRect(await parts.probes.call(tab.id, 'locate', { selector, epoch }))
  return parts.probes.shoot(tab.id, rect)
}

/** The hands of chat `chat` in the window's pages. */
function windowHands(parts: WindowPagesParts, calls: PageCalls, chat: string): WindowHands {
  const tabs = new PageTabs(chat, parts.docs, parts.pages)
  const reads = new Reads()
  /** The actions of one call: each page they reach is that call's. */
  const actsOf = (call: PageCall) => {
    const opens = new PagesOpened(tabs, parts.pages, call.signal)
    const reached =
      <A extends readonly unknown[], R>(work: (tab: PageTab, ...rest: A) => R) =>
      (tab: PageTab, ...rest: A): R => {
        call.reach(tab.id, (url) => opens.take(tab, url))
        return work(tab, ...rest)
      }
    const { signal } = call
    return new HandActs<PageTab>(
      {
        where: 'window',
        tabs: {
          get: (key) => tabs.get(key),
          forOpen: (key, beside, url) => tabs.forOpen(key, beside, url),
          close: (keys) => tabs.close(keys),
          opened: async (tab) => opens.by(tab),
        },
        come: reached((tab) => opens.come(tab)),
        begins: () => () => signal.throwIfAborted(),
        page: reached((tab) => macPage(tab.id, parts.probes, parts.pages, signal)),
        go: reached((tab, url: string) => go(parts, tab, url, signal)),
        shoot: reached((tab, subject: Subject) =>
          untilStopped(shoot(parts, tab, subject, signal), signal),
        ),
      },
      reads,
    )
  }
  const act =
    (action: HandAction): WindowAct =>
    (input) =>
      calls.run(async (call) => answered(action, await actsOf(call).doers[action](input)))
  return {
    kinds: ['browser'],
    description: description('window'),
    fields: browserFields('window'),
    owns: (key) => tabs.owns(key),
    tabs: () => tabs.list(),
    acts: Object.fromEntries(ACTIONS.map((action) => [action, act(action)])),
  }
}

/** Maximum chat page-hands entries retained in the per-window LRU cache. */
const MAX_CHATS = 16

/** The window's hands for every chat, one set each for the run, and the person's stop. */
export function windowPages(parts: WindowPagesParts): {
  readonly hands: (chat: string) => WindowHands
  readonly stop: (id: string) => void
} {
  const made = new Map<string, WindowHands>()
  const calls = new PageCalls()
  return {
    hands: (chat) => {
      const known = made.get(chat)
      if (known !== undefined) {
        made.delete(chat)
        made.set(chat, known)
        return known
      }
      const hands = windowHands(parts, calls, chat)
      made.set(chat, hands)
      while (made.size > MAX_CHATS) {
        const oldest = made.keys().next().value
        if (oldest === undefined) break
        made.delete(oldest)
      }
      return hands
    },
    stop: (id) => {
      calls.stop(id)
      parts.probes.stop(id, STOPPED)
    },
  }
}
