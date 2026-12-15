/**
 * The tab a panel sits beside: which it is, what it shows as it changes, and its selection when a
 * prompt carries it. The panel tells its page each change of the tab's address or title (the
 * composer offers the page as implicit context, as an editor's file is), and nothing once the tab
 * closed. Reading runs `readSelection` in the tab; a page Chrome lets no extension script (its own
 * pages, the web store) is told by what the tab says of itself.
 */
import type { ActivePage, PageTarget } from '@localix-code/contracts'
import type { PageLive } from '@localix-code/runtime'

import { readSelection, selectionOf } from '../page-text.ts'
import { tabOf } from '../panel-path.ts'
import { chromeTab } from './chrome-tab.ts'
import { type PageAt, type PageTarget as Opening, pageTarget } from './page-target.ts'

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

/**
 * The tab's page as it is now, for a prompt's chip: its address, title and selection. Chrome tells
 * no load id and gives an agent no hands here, so `epoch` is null and `agent` false. Null when the
 * tab is gone; a page Chrome lets no extension script (its own pages, the web store) has no
 * selection.
 */
export async function liveTab(target: PageTarget): Promise<PageLive | null> {
  const tab = chromeTab(target)
  if (tab === null) return null
  let now: chrome.tabs.Tab
  try {
    now = await chrome.tabs.get(tab)
  } catch {
    return null
  }
  let selection = ''
  try {
    const [done] = await chrome.scripting.executeScript({
      target: { tabId: tab },
      func: readSelection,
    })
    selection = selectionOf(done?.result)
  } catch {
    // A page no script may run in has no selection to carry.
  }
  return { url: now.url ?? '', title: now.title ?? '', epoch: null, selection, agent: false }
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
  readonly [K in Opening['kind']]: (target: Extract<Opening, { kind: K }>) => Promise<void>
} = {
  focus: (target) => toFront(target.tab),
  open: async (target) => {
    await chrome.tabs.create({ url: target.url, active: true })
  },
}
