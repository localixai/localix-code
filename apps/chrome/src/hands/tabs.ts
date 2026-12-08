/**
 * The tab the agent acts in: the one the panel was opened beside, key `w1`. An address the agent
 * opens loads there, so the person follows it without moving and the chat stays beside it: Chrome
 * opens a side panel only on a person's gesture, so a tab of the agent's own would have none.
 * What the tab shows is kept as Chrome tells it (its events), so a listing reads it at once. No
 * other tab of the person's is ever seen here.
 */
import type { WindowTab } from '@localix-code/runtime'

import { clipped } from './reading.ts'

/** The tab the agent acts in: its key and Chrome's id. */
export interface HandTab {
  readonly key: string
  readonly id: number
}

interface Shows {
  readonly title: string
  readonly url: string
  readonly active: boolean
}

const KEY = 'w1'

const showsOf = (tab: chrome.tabs.Tab): Shows => ({
  title: tab.title ?? '',
  url: tab.url ?? tab.pendingUrl ?? '',
  active: tab.active,
})

export class HandTabs {
  private tab: HandTab | null
  private shows: Shows | null = null

  constructor(panelTab: number | null) {
    this.tab = panelTab === null ? null : { key: KEY, id: panelTab }
    if (panelTab === null) return
    chrome.tabs.onUpdated.addListener((id, _change, tab) => this.saw(id, tab))
    chrome.tabs.onActivated.addListener(({ tabId, windowId }) => this.activated(tabId, windowId))
    chrome.tabs.onRemoved.addListener((id) => this.removed(id))
    chrome.tabs.get(panelTab).then(
      (now) => this.saw(panelTab, now),
      () => this.removed(panelTab),
    )
  }

  /** The tab `key` names, `w1` or none at all. */
  get(key: unknown): HandTab {
    const wanted = typeof key === 'string' && key.trim() !== '' ? key.trim() : KEY
    if (this.tab === null) throw new Error('this chat is beside no tab: there is no page to act in')
    if (wanted !== KEY) {
      throw new Error(
        `there is no browser tab \`${wanted}\`: you act in \`${KEY}\`, the tab beside this chat`,
      )
    }
    return this.tab
  }

  /** The tab as the window's listing says it. */
  list(): WindowTab[] {
    if (this.tab === null) return []
    const shows = this.shows
    const page = shows === null ? '' : `${clipped(shows.title, 80)} (${clipped(shows.url, 200)})`
    return [
      {
        key: this.tab.key,
        kind: 'browser',
        shown: shows?.active === true,
        detail: `${page}, the tab this chat is beside`,
      },
    ]
  }

  private saw(id: number, tab: chrome.tabs.Tab): void {
    if (id === this.tab?.id) this.shows = showsOf(tab)
  }

  private activated(id: number, windowId: number): void {
    if (this.tab === null || this.shows === null) return
    if (id === this.tab.id) this.shows = { ...this.shows, active: true }
    else
      chrome.tabs.get(this.tab.id).then(
        (tab) => tab.windowId === windowId && this.saw(tab.id ?? -1, tab),
        () => {},
      )
  }

  private removed(id: number): void {
    if (id !== this.tab?.id) return
    this.tab = null
    this.shows = null
  }
}
