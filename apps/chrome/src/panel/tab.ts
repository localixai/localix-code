/**
 * The tab a panel sits beside: which it is, what it shows as it changes, and its text when a
 * prompt carries it. The panel tells its page each change of the tab's address or title (the
 * composer offers the page as implicit context, as an editor's file is), and nothing once the tab
 * closed. Reading runs `readPage` in the tab; a page Chrome lets no extension script (its own
 * pages, the web store) is told by what the tab says of itself.
 */
import type { ActivePage } from '@localix-code/contracts'

import { isPageRead, pageContext, readPage, unreadPage } from '../page-text.ts'
import { tabOf } from '../panel-path.ts'
import { type PageAt, type PageTarget, pageTarget } from './page-target.ts'

/** The panel's tab: the one in its address, else the tab in front of its window. */
export async function panelTab(search: string): Promise<number | null> {
  const named = tabOf(search)
  if (named !== null) return named
  const [front] = await chrome.tabs.query({ active: true, currentWindow: true })
  return front?.id ?? null
}

/** What `tabs.onUpdated` says changed, as Chrome's API description types it. */
type Updated = Parameters<Parameters<typeof chrome.tabs.onUpdated.addListener>[0]>[1]

const pageOf = (tab: chrome.tabs.Tab): ActivePage | null =>
  tab.id === undefined || tab.url === undefined
    ? null
    : { tab: tab.id, url: tab.url, title: tab.title ?? '' }

/** Tells `seen` what the tab shows now and on each change, null once it is closed. */
export function watchTab(tab: number, seen: (page: ActivePage | null) => void): () => void {
  chrome.tabs.get(tab).then(
    (now) => seen(pageOf(now)),
    () => seen(null),
  )
  const updated = (id: number, change: Updated, now: chrome.tabs.Tab): void => {
    if (id === tab && (change.url !== undefined || change.title !== undefined)) seen(pageOf(now))
  }
  const removed = (id: number): void => {
    if (id === tab) seen(null)
  }
  chrome.tabs.onUpdated.addListener(updated)
  chrome.tabs.onRemoved.addListener(removed)
  return () => {
    chrome.tabs.onUpdated.removeListener(updated)
    chrome.tabs.onRemoved.removeListener(removed)
  }
}

/** The tab's page as context text, as it is now; null when the tab is gone. */
export async function readTab(tab: number): Promise<string | null> {
  let now: chrome.tabs.Tab
  try {
    now = await chrome.tabs.get(tab)
  } catch {
    return null
  }
  const url = now.url ?? ''
  const title = now.title ?? ''
  try {
    const [done] = await chrome.scripting.executeScript({ target: { tabId: tab }, func: readPage })
    const read: unknown = done?.result
    return isPageRead(read) ? pageContext(read) : unreadPage(url, title, 'the page gave no text')
  } catch (error) {
    return unreadPage(url, title, error instanceof Error ? error.message : String(error))
  }
}

/** Brings the tab to the front of its window. */
async function toFront(tab: number): Promise<void> {
  const now = await chrome.tabs.update(tab, { active: true })
  if (now?.windowId !== undefined) await chrome.windows.update(now.windowId, { focused: true })
}

/** What a click on a page's chip does: its tab, or another showing the page, or a new one. */
export async function showPage(page: PageAt): Promise<void> {
  const target = pageTarget(page, await chrome.tabs.query({}))
  if (target === null) return
  await OPENS[target.kind](target as never)
}

const OPENS: {
  readonly [K in PageTarget['kind']]: (target: Extract<PageTarget, { kind: K }>) => Promise<void>
} = {
  focus: (target) => toFront(target.tab),
  open: async (target) => {
    await chrome.tabs.create({ url: target.url, active: true })
  },
}
