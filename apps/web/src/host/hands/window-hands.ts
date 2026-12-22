/**
 * The agent's hands in the window's own pages (TERM-136, the Mac's in-app browser): the shared
 * actions (`HandActs`) over this window's ports, one set per chat: its pages are that chat's page
 * documents (`page-tabs.ts`), each driven through the probe the shell puts into it
 * (`mac-page.ts`), an address followed to its load by the page's state, a picture taken by the
 * shell, cropped to an element the probe locates. While a call acts in a page that page is marked
 * as worked in, and the person's stop ends what waits there; the page's own tools, steps and
 * guide join the chat's `window` tool (`WindowHands`).
 */
import type { HandAction, Shot, Subject } from '@localix-code/hands'
import { answered, browserFields, description, HandActs, readRect } from '@localix-code/hands'
import type { WindowAct, WindowHands } from '@localix-code/runtime'
import type { DocsStore, WebPages } from '@localix-code/ui'
import { pageWorkBegins } from '@localix-code/ui'

import type { PageProbes } from '../platform/port.ts'
import { macPage } from './mac-page.ts'
import { followLoad } from './page-load.ts'
import type { PageTab } from './page-tabs.ts'
import { stateNow } from '../page-reader.ts'
import { PageTabs } from './page-tabs.ts'

type Input = Readonly<Record<string, unknown>>

/** The actions the pages answer, as the tool lists them. */
const ACTIONS: readonly HandAction[] = ['open', 'interact', 'steps', 'screenshot', 'close', 'guide']

/** What the window's hands are made of. */
export interface WindowPagesParts {
  readonly docs: DocsStore
  readonly pages: WebPages
  readonly probes: PageProbes
}

/** What the person's stop tells the agent. */
const STOPPED = 'the person stopped your work in this page; ask them before acting in it again'

/** `url` loaded in page `tab`: started there when the page is not live yet, followed directly
 *  when the tab already opened at `url`, else moved there without ever waiting for `about:blank`. */
async function go(parts: WindowPagesParts, tab: PageTab, url: string): Promise<boolean> {
  const now = stateNow(parts.pages, tab.id)
  if (now === null) {
    parts.pages.open(tab.id, url)
    return (await followLoad(parts.pages, tab.id, () => undefined)) !== null
  }
  if (now.url === url && !now.loading) return true
  if (now.url === url && now.loading) {
    return (await followLoad(parts.pages, tab.id, () => undefined)) !== null
  }
  if (now.loading && now.url !== 'about:blank') {
    await followLoad(parts.pages, tab.id, () => undefined)
  }
  const state = await followLoad(parts.pages, tab.id, () => parts.pages.go(tab.id, { url }))
  return state !== null
}

/** A picture of `tab`, of the element its subject names when it names one. */
async function shoot(
  parts: WindowPagesParts,
  tab: PageTab,
  { selector, epoch }: Subject,
): Promise<Shot> {
  const rect =
    selector === null
      ? null
      : readRect(await parts.probes.call(tab.id, 'locate', { selector, epoch }))
  return parts.probes.shoot(tab.id, rect)
}

/** The tab an input's action works in, when it names one or the last is known. */
function workedIn(tabs: PageTabs, input: Input): string | null {
  try {
    return tabs.get(input['tab']).id
  } catch {
    return null
  }
}

/** The hands of chat `chat` in the window's pages. */
function windowHands(parts: WindowPagesParts, chat: string): WindowHands {
  const tabs = new PageTabs(chat, parts.docs, parts.pages)
  const acts = new HandActs<PageTab>({
    where: 'window',
    tabs,
    page: (tab) => macPage(tab.id, parts.probes, parts.pages),
    go: (tab, url) => go(parts, tab, url),
    shoot: (tab, subject) => shoot(parts, tab, subject),
  })
  const act =
    (action: HandAction): WindowAct =>
    async (input) => {
      const id = workedIn(tabs, input)
      const ends = id === null ? null : pageWorkBegins(id)
      try {
        return answered(action, await acts.doers[action](input))
      } finally {
        ends?.()
      }
    }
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
  return {
    hands: (chat) => {
      const known = made.get(chat)
      if (known !== undefined) {
        made.delete(chat)
        made.set(chat, known)
        return known
      }
      const hands = windowHands(parts, chat)
      made.set(chat, hands)
      while (made.size > MAX_CHATS) {
        const oldest = made.keys().next().value
        if (oldest === undefined) break
        made.delete(oldest)
      }
      return hands
    },
    stop: (id) => parts.probes.stop(id, STOPPED),
  }
}
