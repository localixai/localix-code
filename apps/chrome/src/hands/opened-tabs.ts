/**
 * The tabs a page opened itself (a link to a new tab, a window for a sign-in), as Chrome tells
 * whose page opened each (`webNavigation.onCreatedNavigationTarget`; a tab's opener is whatever tab
 * was in front). Chrome brings such a tab to the front; beside a chat the person's tab comes back,
 * and the new one waits behind it.
 */
import type { Place } from '@localix-code/hands'

import type { HeldTabs } from './held-tabs.ts'

/** A tab Chrome made for a page of another. */
interface MadeTab {
  readonly id: number
  readonly by: number
  readonly at: number
}

/** How long a tab is taken for one the call just opened, and how long its word is waited for. */
const RECENT_MS = 6000
const WORD_MS = 400

export class OpenedTabs {
  private made: MadeTab[] = []
  private readonly waiting = new Set<() => void>()

  constructor(private readonly held: HeldTabs) {
    chrome.webNavigation.onCreatedNavigationTarget.addListener(({ sourceTabId, tabId }) => {
      this.made.push({ id: tabId, by: sourceTabId, at: performance.now() })
      for (const look of this.waiting) look()
    })
  }

  /** The tabs made of late by the page of `of`, taken out of the list. */
  private take(of: number): readonly number[] {
    const now = performance.now()
    const late = this.made.filter(({ at }) => now - at < RECENT_MS)
    this.made = late.filter(({ by }) => by !== of)
    return late.filter(({ by }) => by === of).map(({ id }) => id)
  }

  /** Until Chrome tells of a tab made, at most a moment. */
  private word(): Promise<void> {
    return new Promise((done) => {
      const end = (): void => {
        clearTimeout(timer)
        this.waiting.delete(end)
        done()
      }
      const timer = setTimeout(end, WORD_MS)
      this.waiting.add(end)
    })
  }

  /** The tabs the page of tab `of` opened, each settled where the agent's tabs stand. */
  async by(of: number, place: Place): Promise<readonly number[]> {
    // A held page tells of a window as it opens it, a little before Chrome has a tab for it.
    const told = this.held.now(of)?.watch.opened().length ?? 0
    let ids = this.take(of)
    if (ids.length < told) {
      await this.word()
      ids = [...ids, ...this.take(of)]
    }
    if (ids.length > 0) await this.settle(ids, place)
    return ids
  }

  /** The person's tab in front again when a new one took its place. */
  private async settle(ids: readonly number[], place: Place): Promise<void> {
    if (place === null) return
    const home = await chrome.tabs.get(place).catch(() => null)
    const front = await Promise.all(ids.map((id) => chrome.tabs.get(id).catch(() => null)))
    const covered = front.some((tab) => tab?.active === true && tab.windowId === home?.windowId)
    if (covered) await chrome.tabs.update(place, { active: true }).catch(() => undefined)
  }
}
