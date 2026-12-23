/**
 * The tabs the agent acts in. Beside a chat, `w1` is the person's tab the panel was opened for: an
 * address the agent opens loads there, so the person follows without moving and the chat stays
 * beside it (Chrome opens a side panel only on a person's gesture, so a tab of the agent's own
 * has none). A second page the agent wants beside it, to compare or work in, is a tab of its own
 * opened side by side with `w1` (Chrome's split view), or behind it where Chrome has none. With no
 * chat beside (another client's agent, through localixd), every tab is the agent's own, in the
 * window's tab group. Only the agent's own tabs are closed here; the person's other tabs are seen
 * only as `groups.ts` lists them. What each tab shows is kept as Chrome tells it (`watch`). The
 * keys are made here alone, under the prefix of the caller's tabs (`keys.ts`): a chat's scope keys
 * them `c:w1`, and every word about a tab names it so.
 */
import type { WindowTab } from '@localix-code/runtime'

import type { KeyPrefix } from './keys.ts'
import { tabKey } from './keys.ts'
import { clipped } from './reading.ts'

/** A tab the agent acts in: its key and Chrome's id. */
export interface HandTab {
  readonly key: string
  readonly id: number
}

/**
 * Where a tab of the agent's own opens: beside the chat's tab, by its id, or with none (`null`)
 * in the window's group Localix.
 */
export type Place = number | null

export interface Shows {
  readonly title: string
  readonly url: string
  readonly active: boolean
}

/** Chrome's side of the tabs; a test passes a fake. */
export interface TabsChrome {
  /** A new blank tab at `place`: its id, and whether it stands side by side with the chat's. */
  readonly create: (place: Place) => Promise<{ readonly id: number; readonly split: boolean }>
  readonly remove: (ids: readonly number[]) => Promise<void>
  /** The tabs the page of tab `of` opened during the call, each put where the agent's own stand
   *  (`place`), the person's view left as it was. */
  readonly opened: (of: number, place: Place) => Promise<readonly number[]>
  /** Tells `saw` each tab's change, and `gone` each tab closed, until the call it returns. */
  readonly watch: (heard: {
    readonly saw: (id: number, shows: Shows) => void
    readonly gone: (id: number) => void
  }) => () => void
}

/** How a tab came to be, as `open` reports it: side by side, behind the chat's, its own, or opened
 *  by a page it acted in. */
export type Made = 'split' | 'behind' | 'own' | 'page' | null

const refused = (why: string): Error => new Error(why)

export class HandTabs {
  private readonly tabs = new Map<string, HandTab>()
  private readonly shows = new Map<number, Shows>()
  private readonly made = new Map<number, Made>()
  private next = 1
  private last: HandTab | null = null
  /** The person's tab the chat is beside, the first key, while it is open. */
  private home: HandTab | null = null
  private readonly unwatch: () => void

  constructor(
    beside: number | null,
    private readonly chrome: TabsChrome,
    /** What every key of these tabs starts with. */
    readonly prefix: KeyPrefix = '',
  ) {
    if (beside !== null) this.home = this.add(beside, null)
    this.unwatch = chrome.watch({
      saw: (id, shows) => {
        if (this.made.has(id)) this.shows.set(id, shows)
      },
      gone: (id) => this.forget(id),
    })
  }

  /** Stops following Chrome's tabs: these tabs are no agent's any more (their caller left). */
  dispose(): void {
    this.unwatch()
  }

  /** The tab `key` names; none means the chat's tab, else the last one opened or used. */
  get(key: unknown): HandTab {
    const wanted = typeof key === 'string' && key.trim() !== '' ? key.trim() : null
    if (wanted === null) {
      const tab = this.home ?? this.last
      if (tab === null) throw refused('there is no tab open yet: `open` one with its `url`')
      return tab
    }
    const tab = this.tabs.get(wanted)
    if (tab === undefined) {
      const known = [...this.tabs.keys()].join(', ')
      throw refused(
        `there is no browser tab \`${wanted}\`${known === '' ? '' : `: the tabs are ${known}`}`,
      )
    }
    this.last = tab
    return tab
  }

  /** The tab an `open` loads in: the one named, the chat's, or a new one of the agent's own. */
  async forOpen(key: unknown, beside: boolean): Promise<{ tab: HandTab; made: Made }> {
    if (typeof key === 'string' && key.trim() !== '') return { tab: this.get(key), made: null }
    const home = this.home
    if (home !== null && !beside) return { tab: home, made: null }
    const place: Place = home === null ? null : home.id
    const { id, split } = await this.chrome.create(place)
    const made: Made = place === null ? 'own' : split ? 'split' : 'behind'
    return { tab: this.add(id, made), made }
  }

  /** The tabs the page of `tab` opened during the call: the agent's from now. */
  async opened(tab: HandTab): Promise<readonly HandTab[]> {
    const ids = await this.chrome.opened(tab.id, this.home?.id ?? null)
    const last = this.last
    const made = ids.filter((id) => !this.made.has(id)).map((id) => this.add(id, 'page'))
    // Beside a chat a call with no tab stays the chat's; with none, the page just opened is next.
    if (this.home !== null) this.last = last
    return made
  }

  /** Closes tabs of the agent's own by key: the keys closed. */
  async close(keys: readonly string[]): Promise<string[]> {
    const tabs = keys.map((key) => {
      const tab = this.get(key)
      if (this.made.get(tab.id) === null)
        throw refused(`${key} is the person's tab beside this chat, and it is never closed here`)
      return tab
    })
    await this.chrome.remove(tabs.map((tab) => tab.id))
    for (const tab of tabs) this.forget(tab.id)
    return tabs.map((tab) => tab.key)
  }

  /** The tabs as the window's listing says them. */
  list(): WindowTab[] {
    return [...this.tabs.values()].map((tab) => {
      const shows = this.shows.get(tab.id)
      const page =
        shows === undefined ? '' : `${clipped(shows.title, 80)} (${clipped(shows.url, 200)}), `
      return {
        key: tab.key,
        kind: 'browser',
        shown: shows?.active === true,
        detail: `${page}${this.whose(tab)}`,
      }
    })
  }

  private whose(tab: HandTab): string {
    const made = this.made.get(tab.id)
    if (made === null) return 'the tab this chat is beside'
    const beside = tabKey(this.prefix, 1)
    if (made === 'split') return `yours, side by side with ${beside}`
    if (made === 'behind') return `yours, behind ${beside}`
    if (made === 'page') return 'yours, opened by a page'
    return 'yours, in the tab group Localix'
  }

  private add(id: number, made: Made): HandTab {
    const tab = { key: tabKey(this.prefix, this.next), id }
    this.next += 1
    this.tabs.set(tab.key, tab)
    this.made.set(id, made)
    this.last = tab
    return tab
  }

  private forget(id: number): void {
    for (const [key, tab] of this.tabs) if (tab.id === id) this.tabs.delete(key)
    this.shows.delete(id)
    this.made.delete(id)
    if (this.last?.id === id) this.last = null
    if (this.home?.id === id) this.home = null
  }
}
